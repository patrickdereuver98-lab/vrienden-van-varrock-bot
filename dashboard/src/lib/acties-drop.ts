"use server";

import { redirect } from "next/navigation";

import { revalidatePath } from "next/cache";
import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { gpTekst, leesGp, parseItems, parseNakijkItems, regelsUit, valideerDropEvent } from "@/lib/domein/drop";
import { lokaalNaarUtc } from "@/lib/domein/tijd";
import { bewaarLes, lesMelding } from "@/lib/ai-les";
import { metEmojis } from "@/lib/emoji-tekst";
import { pingVelden } from "@/lib/ping";
import { db } from "@/lib/supabase/admin";

// Drop-events (bv. het Barrows-event): plannen vanuit een template en screenshots nakijken.
// De bot doet de rest: startbericht, live stand, uitslag (src/cogs/drop_events.py).

const UUR_MINUUT = /^([01]\d|2[0-3]):[0-5]\d$/;

function veldTijd(fd: FormData, naam: string): Date {
  try {
    return lokaalNaarUtc(tekst(fd, naam));
  } catch {
    return new Date(NaN);
  }
}

/** De velden van het drop-formulier, gecontroleerd. */
async function leesDrop(fd: FormData, start: Date, oudEind?: string) {
  const titel = tekst(fd, "titel");
  let eind = veldTijd(fd, "eind");
  // Een ongewijzigd einde (het veld werkt per minuut) houdt zijn waarde en mag al voorbij zijn:
  // tijdens het inleveren en nakijken moet je de pot nog kunnen verbeteren.
  const zelfde = !!oudEind && Math.floor(eind.getTime() / 60_000) === Math.floor(Date.parse(oudEind) / 60_000);
  if (zelfde) eind = new Date(oudEind!);
  if (Number.isNaN(start.getTime())) return { probleem: fout("Kies een starttijd.", "start") };
  if (Number.isNaN(eind.getTime())) return { probleem: fout("Kies een eindtijd.", "eind") };
  const items = parseItems(tekst(fd, "items"));
  const pot = leesGp(tekst(fd, "pot"));
  const hoofdprijs = leesGp(tekst(fd, "hoofdprijs"));
  const wachtwoord = tekst(fd, "wachtwoord");
  const kanaal = tekst(fd, "kanaal");
  const marge = Number(tekst(fd, "marge") || "15");
  const probleem = valideerDropEvent({ titel, start, eind, items, pot, hoofdprijs, wachtwoord, kanaal, marge },
    zelfde ? new Date(0) : new Date());
  if (probleem) return { probleem: fout(probleem[1], probleem[0]) };
  const regels = {
    items, pot_gp: pot!, hoofdprijs_gp: hoofdprijs!, marge_minuten: marge,
    automatisch: fd.get("automatisch") === "on", tijd_controleren: fd.get("tijd_controleren") === "on",
    dink: fd.get("dink") === "on",
  };
  const [startTekst, eisen] = await metEmojis([tekst(fd, "tekst_start"), tekst(fd, "tekst_eisen")]);
  if (!startTekst) return { probleem: fout("Schrijf het startbericht.", "tekst_start") };
  if (startTekst.length > 1900) return { probleem: fout(`Het startbericht is ${startTekst.length} tekens, maximaal 1900.`, "tekst_start") };
  if (eisen.length > 1500) return { probleem: fout(`Het eisenbericht is ${eisen.length} tekens, maximaal 1500.`, "tekst_eisen") };
  return { titel, eind, wachtwoord, kanaal, regels, teksten: { start: startTekst, eisen } };
}

/**
 * Gepland of lopend drop-event aanpassen. Loopt het al, dan blijven start en inleverkanaal staan.
 * De bot past het startbericht, het eisenbericht en de agenda binnen een minuut aan.
 */
export async function bewerkDrop(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(`/events/${id}`, async (door) => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fout("Event niet gevonden.");
    type Rij = { title: string; status: string; starts_at: string; ends_at: string; inlever_kanaal_id: string | null; regels: Record<string, unknown> | null };
    const e = await schrijf<Rij | null>(db().from("events")
      .select("title,status,starts_at,ends_at,inlever_kanaal_id,regels").eq("id", id).eq("type", "DROP").maybeSingle());
    if (!e) return fout("Event niet gevonden.");
    if (e.status !== "gepland" && e.status !== "actief") return fout("Dit event is al afgelopen of geannuleerd.");
    const begonnen = e.status === "actief" || Date.parse(e.starts_at) <= Date.now();
    const start = begonnen ? new Date(e.starts_at) : veldTijd(fd, "start");
    if (!begonnen && start <= new Date()) return fout("Kies een starttijd in de toekomst.", "start");
    const d = await leesDrop(fd, start, e.ends_at);
    if ("probleem" in d) return d.probleem!;
    const rijen = await schrijf<unknown[]>(db().from("events").update({
      title: d.titel, starts_at: start.toISOString(), ends_at: d.eind.toISOString(), wachtwoord: d.wachtwoord,
      inlever_kanaal_id: begonnen ? e.inlever_kanaal_id : d.kanaal,
      regels: { ...(e.regels ?? {}), ...d.regels }, teksten: d.teksten,
    }).eq("id", id).in("status", ["gepland", "actief"]).select("id"));
    if (!rijen?.length) return fout("Dit event is intussen afgelopen of geannuleerd.");
    await log(`Drop-event aangepast: ${d.titel}`, door, "info", { actie: "drop.aanpassen", details: { event_id: id } });
    return ok("Opgeslagen. De bot past Discord binnen een minuut aan.");
  });
}

/** Nieuw drop-event. Met "opslaan als template" worden de instellingen ook de nieuwe standaard. */
export async function maakDropEvent(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  let nieuwId = "";
  const resultaat = await beveiligd("/events", async (door) => {
    const start = veldTijd(fd, "start");
    const d = await leesDrop(fd, start);
    if ("probleem" in d) return d.probleem!;
    const { titel, eind, wachtwoord, kanaal, teksten } = d;
    const { items, pot_gp: pot } = d.regels;
    const regels = { ...regelsUit(null), ...d.regels };
    const { count } = await db().from("events").select("id", { count: "exact", head: true })
      .eq("type", "DROP").eq("title", titel).eq("starts_at", start.toISOString()).in("status", ["gepland", "actief"]);
    if (count) return fout("Dit event bestaat al: dezelfde naam en starttijd. Kijk bij Events.");
    const event = await schrijf<{ id: string }>(db().from("events").insert({
      type: "DROP", title: titel, metric: "", starts_at: start.toISOString(), ends_at: eind.toISOString(),
      status: start <= new Date() ? "actief" : "gepland", bron: "dashboard", created_by: `dashboard:${door}`,
      wachtwoord, inlever_kanaal_id: kanaal, regels, teksten, ...(await pingVelden(fd)),
    }).select("id").single());
    nieuwId = event.id;

    const templateNaam = tekst(fd, "template_naam");
    if (fd.get("als_template") === "on" && templateNaam) {
      const lokaal = (d: string) => (UUR_MINUUT.test(d) ? d : null);
      await schrijf(db().from("event_templates").upsert({
        naam: templateNaam.slice(0, 60), titel, teksten, regels, inlever_kanaal_id: kanaal, wachtwoord,
        start_tijd: lokaal(tekst(fd, "start").slice(11, 16)), eind_tijd: lokaal(tekst(fd, "eind").slice(11, 16)),
        updated_at: new Date().toISOString(),
      }, { onConflict: "naam" }));
    }
    await log(`Drop-event aangemaakt: ${titel} (pot ${gpTekst(pot)}, ${items.length} items)`, door,
      "info", { actie: "drop.aanmaken", details: { event_id: event.id } });
    return ok(`${titel} staat klaar. Op de starttijd plaatst de bot het startbericht met het wachtwoord en het eisenbericht.`);
  });
  if (resultaat?.ok && nieuwId) redirect(`/events/${nieuwId}?nieuw=1`);
  return resultaat;
}

/** Staff kijkt een screenshot na: goedkeuren (met de juiste items) of afkeuren met reden. */
export async function beoordeelDrop(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const eventId = tekst(fd, "event_id");
  return beveiligd(`/events/${eventId}`, async (door) => {
    const id = tekst(fd, "id");
    const [{ data: inz }, { data: event }] = await Promise.all([
      db().from("event_inzendingen").select("id,status,naam,rsn").eq("id", id).eq("event_id", eventId).maybeSingle(),
      db().from("events").select("regels,status").eq("id", eventId).maybeSingle(),
    ]);
    if (!inz || !event) return fout("Inzending niet gevonden.");
    if (fd.get("alleen_open") && inz.status !== "twijfel") return fout("Deze is al beoordeeld, bv. door iemand anders.");
    if (event.status === "afgelopen") return fout("De uitslag is al gepost; dit telt niet meer mee.");
    if (event.status !== "gepland" && event.status !== "actief") return fout("Dit event is geannuleerd; een besluit telt niet meer mee.");
    if (inz.status === "nieuw") return fout("De bot is deze screenshot nog aan het lezen. Probeer het zo opnieuw.");
    const goed = tekst(fd, "besluit") === "goed";
    const nu = new Date().toISOString();
    let gewijzigd: unknown[];
    if (goed) {
      const { items, onbekend } = parseNakijkItems(tekst(fd, "items"), regelsUit(event.regels).items);
      if (onbekend.length) return fout(`Niet in de itemlijst: ${onbekend.join(", ")}.`, "items");
      if (!items.length) return fout("Zet minstens één item in de lijst, of keur af.", "items");
      const rsn = tekst(fd, "rsn").slice(0, 40) || inz.rsn;
      gewijzigd = await schrijf<unknown[]>(db().from("event_inzendingen").update({
        status: "goedgekeurd", items, rsn, reden: "Goedgekeurd door staff.", beoordeeld_door: door, beoordeeld_op: nu,
        gemeld: false,
      }).eq("id", id).eq("status", inz.status).select("id"));
    } else {
      const reden = tekst(fd, "reden").slice(0, 200) || "Afgekeurd door staff.";
      gewijzigd = await schrijf<unknown[]>(db().from("event_inzendingen").update({
        status: "afgekeurd", reden, beoordeeld_door: door, beoordeeld_op: nu, gemeld: false,
      }).eq("id", id).eq("status", inz.status).select("id"));
    }
    if (!gewijzigd?.length) return fout("Deze is net al beoordeeld, bv. door iemand anders.");
    revalidatePath("/nakijken");
    await log(`Drop-screenshot ${goed ? "goedgekeurd" : "afgekeurd"} (${inz.rsn ?? inz.naam ?? "onbekend"})`, door,
      "info", { actie: "drop.nakijken" });
    const les = await bewaarLes("drop_event", tekst(fd, "les"), goed, door, "DROP");
    return ok((goed ? "Goedgekeurd. De bot past de reactie en de stand binnen een minuut aan."
      : "Afgekeurd. De bot zet de reden binnen een minuut onder de screenshot.") + lesMelding[les]);
  });
}
