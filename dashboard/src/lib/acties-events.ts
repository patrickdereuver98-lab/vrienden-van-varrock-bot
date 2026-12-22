"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { metSoort, parsePrijzen, prijzenUit, valideerEvent } from "@/lib/domein/events";
import { wijzigingTekst, wijzigingen } from "@/lib/domein/logboek";
import { geheelGetal } from "@/lib/domein/instellingen";
import { lokaalNaarUtc } from "@/lib/domein/tijd";
import { db } from "@/lib/supabase/admin";

// Events aanpassen, prijzen en de eventinstellingen.

/**
 * BOTW, SOTW of los event aanpassen: titel, tijden en prijzen. De start kan alleen zolang het event nog niet loopt.
 * Is het al aangekondigd, dan werkt de bot de aankondiging en het agenda-item bij (geen nieuw bericht).
 */
export async function bewerkEvent(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(`/events/${id}`, async (door) => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fout("Event niet gevonden.");
    type Rij = { type: string; title: string; metric: string; status: string; starts_at: string; ends_at: string;
      prijzen: unknown; announce_message_id: string | null; discord_event_id: string | null };
    const e = await schrijf<Rij | null>(db().from("events")
      .select("type,title,metric,status,starts_at,ends_at,prijzen,announce_message_id,discord_event_id").eq("id", id).maybeSingle());
    if (!e || e.type === "DROP") return fout("Event niet gevonden.");
    if (e.status !== "gepland" && e.status !== "actief") return fout("Dit event is al afgelopen of geannuleerd.");
    const titel = tekst(fd, "titel");
    // Het formulier werkt per minuut; een ongewijzigde tijd houdt zijn eigen waarde (ook seconden).
    const perMinuut = (d: Date) => Math.floor(d.getTime() / 60_000);
    const zelfde = (formulier: Date, oud: string) => (perMinuut(formulier) === perMinuut(new Date(oud)) ? new Date(oud) : formulier);
    const start = e.status === "gepland" ? zelfde(lokaalNaarUtc(tekst(fd, "start")), e.starts_at) : new Date(e.starts_at);
    const eind = zelfde(lokaalNaarUtc(tekst(fd, "eind")), e.ends_at);
    if (Number.isNaN(start.getTime())) return fout("Kies een starttijd.", "start");
    if (Number.isNaN(eind.getTime())) return fout("Kies een eindtijd.", "eind");
    const probleem = valideerEvent(e.type, titel, e.metric, start, eind);
    if (probleem) return fout(probleem);
    if (e.status === "gepland" && start.getTime() !== Date.parse(e.starts_at) && start <= new Date()) {
      return fout("Kies een starttijd in de toekomst, of laat hem staan.", "start");
    }
    const nieuw = { title: titel, starts_at: start.toISOString(), ends_at: eind.toISOString(), prijzen: parsePrijzen(tekst(fd, "prijzen")) };
    const veranderd = wijzigingen(
      { title: e.title, starts_at: new Date(e.starts_at).toISOString(), ends_at: new Date(e.ends_at).toISOString(), prijzen: prijzenUit(e.prijzen) },
      nieuw);
    if (!Object.keys(veranderd).length) return ok("Er was niets veranderd.");
    const rijen = await schrijf<unknown[]>(db().from("events").update(nieuw).eq("id", id).in("status", ["gepland", "actief"]).select("id"));
    if (!rijen?.length) return fout("Dit event is intussen afgelopen of geannuleerd.");
    const inDiscord = !!(e.announce_message_id || e.discord_event_id);
    if (inDiscord) {
      await schrijf(db().from("bot_opdrachten").insert({ soort: "event_bijwerken", aangevraagd_door: door, payload: { event_id: id } }));
    }
    await log(`Event aangepast: ${metSoort(e.type, titel)}: ${wijzigingTekst(veranderd, { title: "titel", starts_at: "start", ends_at: "einde" })}`,
      door, "info", { actie: "event.bewerken", details: veranderd });
    return ok(inDiscord ? "Opgeslagen. De bot werkt de aankondiging en de Discord-agenda binnen een minuut bij." : "Opgeslagen.");
  });
}

/** Prijs als uitgekeerd markeren (of terugzetten). */
export async function zetPrijsUitgekeerd(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/winnaars", async (door) => {
    const uitgekeerd = tekst(fd, "uitgekeerd") === "ja";
    const rijen = await schrijf<{ rsn: string; prijs: string | null }[]>(db().from("event_winners")
      .update({ prijs_uitgekeerd: uitgekeerd }).eq("event_id", tekst(fd, "event_id"))
      .eq("rsn_normalized", tekst(fd, "rsn_normalized")).select("rsn,prijs"));
    if (!rijen?.length) return fout("Winnaar niet gevonden.");
    await log(`Prijs ${uitgekeerd ? "uitgekeerd" : "teruggezet"}: ${rijen[0].prijs ?? "?"} aan ${rijen[0].rsn}`, door);
    return ok(uitgekeerd ? "Gemarkeerd als uitgekeerd." : "Teruggezet naar nog uit te keren.");
  });
}

/** Meerdere prijzen tegelijk als uitgekeerd markeren. Elke keuze is "event_id|rsn_normalized". */
export async function zetPrijzenUitgekeerd(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/winnaars", async (door) => {
    const keuzes = [...new Set(fd.getAll("prijs").map(String))]
      .map((k) => k.split("|"))
      .filter((d): d is [string, string] => d.length === 2 && /^[0-9a-f-]{36}$/i.test(d[0]) && !!d[1] && d[1].length <= 40)
      .slice(0, 200);
    if (!keuzes.length) return fout("Vink eerst minstens één prijs aan.");
    const namen: string[] = [];
    for (const [eventId, rsn] of keuzes) {
      const rijen = await schrijf<{ rsn: string; prijs: string | null }[]>(db().from("event_winners")
        .update({ prijs_uitgekeerd: true }).eq("event_id", eventId).eq("rsn_normalized", rsn)
        .eq("prijs_uitgekeerd", false).select("rsn,prijs"));
      for (const r of rijen ?? []) namen.push(`${r.prijs ?? "?"} aan ${r.rsn}`);
    }
    if (!namen.length) return fout("Deze prijzen waren al uitgekeerd.");
    await log(`${namen.length} prijs${namen.length === 1 ? "" : "zen"} uitgekeerd: ${namen.join(", ")}`, door, "info",
      { actie: "prijzen.uitgekeerd" });
    return ok(`${namen.length} prijs${namen.length === 1 ? "" : "zen"} gemarkeerd als uitgekeerd.`);
  });
}

export async function slaEventInstellingenOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events/instellingen", async (door) => {
    const waarden = {
      stand_interval_minuten: geheelGetal(fd.get("stand_interval_minuten"), 15, 1440, "Live stand"),
      event_prijzen: parsePrijzen(tekst(fd, "event_prijzen")),
    };
    await schrijf(db().from("bot_settings").upsert(Object.entries(waarden).map(([key, value]) => ({ key, value }))));
    await log(`Eventinstellingen opgeslagen: live stand elke ${waarden.stand_interval_minuten} min`, door);
    return ok("Opgeslagen. Een nieuw event begint met deze prijzen.");
  });
}
