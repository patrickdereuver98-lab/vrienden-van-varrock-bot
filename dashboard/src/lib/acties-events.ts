"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { parsePrijzen, valideerEvent } from "@/lib/domein/events";
import { geheelGetal, parseUurMinuut } from "@/lib/domein/instellingen";
import { metricLabel } from "@/lib/domein/osrs";
import { lokaalNaarUtc } from "@/lib/domein/tijd";
import { db } from "@/lib/supabase/admin";

// Voorstellen (concepten) van de bot, prijzen en de eventinstellingen.

/** Keur een voorstel goed, eventueel aangepast: het wordt een gewoon event en de bot kondigt het aan. */
export async function keurConceptGoed(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async (door) => {
    const id = tekst(fd, "id");
    const concept = await schrijf<{ type: string; status: string } | null>(
      db().from("event_concepten").select("type,status").eq("id", id).maybeSingle());
    if (!concept || concept.status !== "open") return fout("Dit voorstel is al verwerkt.");
    const titel = tekst(fd, "titel");
    const metric = tekst(fd, "metric");
    const start = lokaalNaarUtc(tekst(fd, "start"));
    const eind = lokaalNaarUtc(tekst(fd, "eind"));
    const prijzen = parsePrijzen(tekst(fd, "prijzen"));
    const probleem = valideerEvent(concept.type, titel, metric, start, eind);
    if (probleem) return fout(probleem);
    // Eerst het voorstel vastzetten, zodat twee keer klikken geen twee events geeft.
    const geclaimd = await schrijf<unknown[]>(db().from("event_concepten")
      .update({ status: "goedgekeurd", beoordeeld_door: door, metric, title: titel,
        starts_at: start.toISOString(), ends_at: eind.toISOString(), prijzen })
      .eq("id", id).eq("status", "open").select("id"));
    if (!geclaimd?.length) return fout("Dit voorstel is al verwerkt.");
    const event = await schrijf<{ id: string }>(db().from("events").insert({
      type: concept.type, title: titel, metric, starts_at: start.toISOString(), ends_at: eind.toISOString(),
      status: start <= new Date() ? "actief" : "gepland", bron: "dashboard", created_by: `dashboard:${door}`, prijzen,
    }).select("id").single());
    await schrijf(db().from("event_concepten").update({ event_id: event.id }).eq("id", id));
    await log(`Voorstel goedgekeurd: [${concept.type}] ${titel} (${metricLabel(metric)})`, door);
    return ok(`${titel} staat gepland. De bot kondigt het binnen een minuut aan; daarna volgt een nieuw voorstel.`);
  });
}

export async function wijsConceptAf(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async (door) => {
    const rijen = await schrijf<{ type: string; metric: string }[]>(db().from("event_concepten")
      .update({ status: "afgewezen", beoordeeld_door: door }).eq("id", tekst(fd, "id")).eq("status", "open")
      .select("type,metric"));
    if (!rijen?.length) return fout("Dit voorstel is al verwerkt.");
    await log(`Voorstel afgewezen: [${rijen[0].type}] ${metricLabel(rijen[0].metric)}`, door);
    return ok("Afgewezen. De bot doet binnen een uur een nieuw voorstel met een andere skill of boss.");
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
  return beveiligd("/instellingen", async (door) => {
    const waarden = {
      stand_interval_minuten: geheelGetal(fd.get("stand_interval_minuten"), 15, 1440, "Live stand"),
      event_prijzen: parsePrijzen(tekst(fd, "event_prijzen")),
      concept_startdag: geheelGetal(fd.get("concept_startdag"), 0, 6, "Startdag"),
      concept_starttijd: parseUurMinuut(tekst(fd, "concept_starttijd")),
      concept_duur_dagen: geheelGetal(fd.get("concept_duur_dagen"), 1, 31, "Duur"),
    };
    await schrijf(db().from("bot_settings").upsert(Object.entries(waarden).map(([key, value]) => ({ key, value }))));
    await log(`Eventinstellingen opgeslagen: live stand elke ${waarden.stand_interval_minuten} min`, door);
    return ok("Opgeslagen. Nieuwe voorstellen gebruiken deze instellingen.");
  });
}
