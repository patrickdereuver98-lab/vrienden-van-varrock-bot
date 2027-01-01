"use server";

import { knip, lengte, MAX_CONCEPT } from "@/lib/domein/bericht";
import { metEmoji } from "@/lib/emoji-tekst";
import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { bingoWinnaars, heeftKanalen, type Bingo, type BingoTeam } from "@/lib/domein/bingo";
import { herhaalProbleem, legePlekTussen, MAX_LOCATIE, metSoort, prijzenUit, prijzenUitVelden, staffKiestWinnaar, statusNu, valideerEvent } from "@/lib/domein/events";
import { wijzigingTekst, wijzigingen } from "@/lib/domein/logboek";
import { normaliseerRsn } from "@/lib/domein/osrs";
import { lokaalNaarUtc } from "@/lib/domein/tijd";
import { vereisEigenaar } from "@/lib/auth";
import { leesEventTeksten, MAX_EVENTTEKST, onbekendWoord, tekstenVoor } from "@/lib/domein/eventteksten";
import { laatsteKanalenTaak } from "@/lib/data";
import { boekUitPot, haalPrijsUitPot, potKeuze, type PotKeuze } from "@/lib/prijs-clanpot";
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
      prijzen: unknown; announce_message_id: string | null; discord_event_id: string | null; aankondiging: string | null;
      locatie: string | null; meedoen: boolean; herhaal: boolean; teksten: Record<string, unknown> | null };
    const e = await schrijf<Rij | null>(db().from("events")
      .select("type,title,metric,status,starts_at,ends_at,prijzen,announce_message_id,discord_event_id,aankondiging,teksten,locatie,meedoen,herhaal").eq("id", id).maybeSingle());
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
    const prijsVelden = fd.getAll("prijs").map((p) => String(p).trim());
    if (legePlekTussen(prijsVelden)) {
      return fout("Er zit een lege plek tussen de prijzen. Vul hem in of schuif de prijzen zelf op.", "prijs");
    }
    const probleem = valideerEvent(e.type, titel, e.metric, start, eind);
    if (probleem) return fout(probleem);
    if (e.status === "gepland" && start.getTime() !== Date.parse(e.starts_at) && start <= new Date()) {
      return fout("Kies een starttijd in de toekomst, of laat hem staan.", "start");
    }
    const aankondiging = await metEmoji(String(fd.get("aankondiging") ?? "").replace(/\r\n/g, "\n").trim());
    if (!aankondiging && e.aankondiging) return fout("De aankondiging is leeg.", "aankondiging");
    if (lengte(aankondiging) > MAX_CONCEPT) return fout(`De aankondiging is te lang (maximaal ${MAX_CONCEPT} tekens).`, "aankondiging");
    const teksten = leesEventTeksten(e.metric, (s) => String(fd.get(`tekst_${s}`) ?? ""), e.teksten ?? {});
    for (const { sleutel } of tekstenVoor(e.metric)) {
      if (!teksten[sleutel]) continue;
      const vreemd = onbekendWoord(sleutel, String(teksten[sleutel]));
      if (vreemd) return fout(`${vreemd} vult de bot hier niet in. Haal het weg.`, `tekst_${sleutel}`);
      const met = await metEmoji(String(teksten[sleutel]));
      if (lengte(met) > MAX_EVENTTEKST) return fout(`Een van de latere berichten is te lang (maximaal ${MAX_EVENTTEKST} tekens).`, `tekst_${sleutel}`);
      teksten[sleutel] = met;
    }
    // Vergelijken per veld: de database geeft de sleutels niet altijd in dezelfde volgorde terug.
    const tekstenAnders = tekstenVoor(e.metric).some(({ sleutel }) => (teksten[sleutel] ?? "") !== (e.teksten?.[sleutel] ?? ""));
    // Een leeg veld is null in de database, zodat "niets veranderd" klopt. De velden staan alleen bij een eigen event.
    const eigen = e.type === "LOS" ? { locatie: knip(tekst(fd, "locatie"), MAX_LOCATIE) || null, meedoen: fd.get("meedoen") === "ja", herhaal: fd.get("herhaal") === "ja" } : {};
    const herhaalFout = eigen.herhaal ? herhaalProbleem(e.type, start, eind, aankondiging, teksten) : null;
    if (herhaalFout) return fout(herhaalFout.tekst, herhaalFout.veld);
    const nieuw = { ...eigen, ...(aankondiging ? { aankondiging } : {}), title: titel, starts_at: start.toISOString(), ends_at: eind.toISOString(), prijzen: prijzenUitVelden(prijsVelden) };
    const veranderd = wijzigingen(
      { aankondiging: e.aankondiging ?? "", title: e.title, starts_at: new Date(e.starts_at).toISOString(), ends_at: new Date(e.ends_at).toISOString(), prijzen: prijzenUit(e.prijzen), ...(e.type === "LOS" ? { locatie: e.locatie, meedoen: e.meedoen, herhaal: e.herhaal } : {}) },
      nieuw);
    if (!Object.keys(veranderd).length && !tekstenAnders) return ok("Er was niets veranderd.");
    const rijen = await schrijf<unknown[]>(db().from("events").update(tekstenAnders ? { ...nieuw, teksten } : nieuw).eq("id", id).in("status", ["gepland", "actief"]).select("id"));
    if (!rijen?.length) return fout("Dit event is intussen afgelopen of geannuleerd.");
    // Alleen de latere berichten anders: die staan nog niet in Discord.
    const inDiscord = !!(e.announce_message_id || e.discord_event_id) && Object.keys(veranderd).some((k) => k !== "herhaal");
    if (inDiscord) {
      await schrijf(db().from("bot_opdrachten").insert({ soort: "event_bijwerken", aangevraagd_door: door, payload: { event_id: id } }));
    }
    await log(`Event aangepast: ${metSoort(e.type, titel)}: ${[veranderd.aankondiging ? "aankondiging aangepast" : "", tekstenAnders ? "latere berichten aangepast" : "", wijzigingTekst(
        Object.fromEntries(Object.entries(veranderd).filter(([k]) => k !== "aankondiging")), { title: "titel", starts_at: "start", ends_at: "einde", locatie: "waar", meedoen: "knop Ik doe mee", herhaal: "elke week" })].filter(Boolean).join(", ")}`,
      door, "info", { actie: "event.bewerken", details: veranderd });
    return ok(inDiscord ? "Opgeslagen. De bot werkt de aankondiging en de Discord-agenda binnen een minuut bij." : "Opgeslagen.");
  });
}

/** Winnaars van een eigen event zonder KC of XP: staff vult na afloop per prijs een naam in. Opnieuw opslaan verbetert de lijst. */
export async function slaWinnaarsOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(`/events/${id}`, async (door) => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fout("Event niet gevonden.");
    const e = await schrijf<{ type: string; metric: string; title: string; status: string; starts_at: string; ends_at: string; prijzen: unknown } | null>(
      db().from("events").select("type,metric,title,status,starts_at,ends_at,prijzen").eq("id", id).maybeSingle());
    if (!e || !staffKiestWinnaar(e)) return fout("Bij dit event vul je geen winnaars in.");
    if (statusNu(e) !== "afgelopen") return fout("Het event is nog niet afgelopen.");
    const namen = fd.getAll("winnaar").map((n) => String(n).trim());
    const rijen = prijzenUit(e.prijzen).flatMap((prijs, i) => (namen[i]
      ? [{ event_id: id, positie: i + 1, rsn: namen[i], rsn_normalized: normaliseerRsn(namen[i]), gained: 0, prijs }] : []));
    if (!rijen.length) return fout("Vul minstens één winnaar in.", "winnaar");
    if (rijen.some((r) => r.rsn.length > 12 || !r.rsn_normalized)) return fout("Een RSN is maximaal 12 tekens.", "winnaar");
    if (new Set(rijen.map((r) => r.rsn_normalized)).size !== rijen.length) return fout("Dezelfde naam staat er twee keer in.", "winnaar");
    const oud = await schrijf<{ rsn: string; rsn_normalized: string; prijs: string | null; prijs_uitgekeerd: boolean }[]>(
      db().from("event_winners").select("rsn,rsn_normalized,prijs,prijs_uitgekeerd").eq("event_id", id));
    // Een uitgekeerde prijs mag niet stil verdwijnen of een andere prijs worden.
    const vast = oud.find((o) => o.prijs_uitgekeerd && !rijen.some((r) => r.rsn_normalized === o.rsn_normalized && r.prijs === o.prijs));
    if (vast) return fout(`De prijs van ${vast.rsn} is al uitgekeerd. Zet dat eerst terug bij Prijzen.`, "winnaar");
    await schrijf(db().from("event_winners").upsert(rijen, { onConflict: "event_id,rsn_normalized" }));
    const weg = oud.filter((o) => !rijen.some((r) => r.rsn_normalized === o.rsn_normalized)).map((o) => o.rsn_normalized);
    if (weg.length) {
      // Intussen door een collega op uitgekeerd gezet: laten staan en melden.
      const gewist = await schrijf<unknown[]>(db().from("event_winners").delete().eq("event_id", id).in("rsn_normalized", weg)
        .eq("prijs_uitgekeerd", false).select("rsn"));
      if (gewist.length < weg.length) return fout("Een oude winnaar kreeg intussen de prijs al. Ververs de pagina en kijk de lijst na.", "winnaar");
    }
    await log(`Winnaars van ${e.title}: ${rijen.map((r) => `${r.rsn} (${r.prijs})`).join(", ")}`, door, "info", { actie: "event.winnaars" });
    return ok("Opgeslagen. De winnaars staan ook bij Prijzen.");
  });
}

/** Prijs als uitgekeerd markeren (of terugzetten). */
export async function zetPrijsUitgekeerd(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/winnaars", async (door) => {
    const uitgekeerd = tekst(fd, "uitgekeerd") === "ja";
    const eventId = tekst(fd, "event_id");
    const bingoId = /^bingo:([0-9a-f-]{36})$/i.exec(eventId)?.[1];
    // Eerst uit de pot: mislukt daarna het vinkje, dan kan staff het gewoon nog eens proberen.
    const uitPot = !uitgekeerd && await haalPrijsUitPot(`${eventId}|${tekst(fd, "rsn_normalized")}`, door);
    let rijen: { rsn: string; prijs: string | null }[] | null;
    if (bingoId) {
      const rij = await zetBingoPrijs(bingoId, tekst(fd, "rsn_normalized"), uitgekeerd);
      rijen = rij ? [rij] : [];
    } else {
      rijen = await schrijf<{ rsn: string; prijs: string | null }[]>(db().from("event_winners")
        .update({ prijs_uitgekeerd: uitgekeerd }).eq("event_id", eventId)
        .eq("rsn_normalized", tekst(fd, "rsn_normalized")).select("rsn,prijs"));
    }
    if (!rijen?.length) return fout("Winnaar niet gevonden.");
    await log(`Prijs ${uitgekeerd ? "uitgekeerd" : "teruggezet"}: ${rijen[0].prijs ?? "?"} aan ${rijen[0].rsn}`, door);
    if (uitgekeerd) return ok("Gemarkeerd als uitgekeerd.");
    return ok(uitPot ? "Teruggezet. Het bedrag staat ook weer in de clanpot." : "Teruggezet naar nog uit te keren.");
  });
}

/** Bingo-prijzen staan per team op de bingo zelf (`prijzen_uitgekeerd`), niet in event_winners. */
async function zetBingoPrijs(bingoId: string, team: string, uitgekeerd: boolean): Promise<{ rsn: string; prijs: string } | null> {
  // Alleen schrijven als niemand de bingo intussen aanpaste, anders verdwijnt het vinkje van een collega.
  for (let poging = 0; poging < 4; poging++) {
    const { data } = await db().from("bingos").select("*").eq("id", bingoId).maybeSingle();
    if (!data) return null;
    const bingo = data as Bingo & { updated_at: string };
    const rij = bingoWinnaars(bingo).find((w) => normaliseerRsn(w.rsn) === team);
    if (!rij?.prijs || rij.prijs_uitgekeerd === uitgekeerd) return null;
    const rest = (bingo.prijzen_uitgekeerd ?? []).filter((t) => t !== team);
    const rijen = await schrijf<unknown[]>(db().from("bingos")
      .update({ prijzen_uitgekeerd: uitgekeerd ? [...rest, team] : rest, updated_at: new Date().toISOString() })
      .eq("id", bingoId).eq("updated_at", bingo.updated_at).select("id"));
    if (rijen?.length) return { rsn: rij.rsn, prijs: rij.prijs };
  }
  throw new Error("De bingo werd tegelijk aangepast. Probeer het opnieuw.");
}

/** Meerdere prijzen tegelijk als uitgekeerd markeren. Elke keuze is "event_id|rsn_normalized". */
export async function zetPrijzenUitgekeerd(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/winnaars", async (door) => {
    const keuzes = [...new Set(fd.getAll("prijs").map(String))]
      .map((k) => k.split("|"))
      .filter((d): d is [string, string] => d.length === 2 && /^(bingo:)?[0-9a-f-]{36}$/i.test(d[0]) && !!d[1] && d[1].length <= 80)
      .slice(0, 200);
    if (!keuzes.length) return fout("Vink eerst minstens één prijs aan.");
    let pot: PotKeuze | null = null;
    if (tekst(fd, "clanpot") === "ja") {
      const keuze = await potKeuze(keuzes.map((k) => k.join("|")), tekst(fd, "houder"), fd.get("bevestigd") === "ja");
      if ("melding" in keuze) return keuze.melding;
      pot = keuze;
    }
    const zetTerug = (eventId: string, rsn: string) => (eventId.startsWith("bingo:")
      ? zetBingoPrijs(eventId.slice(6), rsn, false)
      : schrijf(db().from("event_winners").update({ prijs_uitgekeerd: false }).eq("event_id", eventId).eq("rsn_normalized", rsn)));
    const namen: string[] = [];
    for (const [eventId, rsn] of keuzes) {
      const bingoId = eventId.startsWith("bingo:") ? eventId.slice(6) : null;
      const rijen = bingoId ? await zetBingoPrijs(bingoId, rsn, true).then((r) => (r ? [r] : []))
        : await schrijf<{ rsn: string; prijs: string | null }[]>(db().from("event_winners")
          .update({ prijs_uitgekeerd: true }).eq("event_id", eventId).eq("rsn_normalized", rsn)
          .eq("prijs_uitgekeerd", false).select("rsn,prijs"));
      if (pot && rijen?.length) {
        try {
          await boekUitPot(pot, `${eventId}|${rsn}`, door);
        } catch (e) {
          await zetTerug(eventId, rsn); // niet geboekt, dus ook niet afgevinkt
          throw e;
        }
      }
      for (const r of rijen ?? []) namen.push(`${r.prijs ?? "?"} aan ${r.rsn}`);
    }
    if (!namen.length) return fout("Deze prijzen waren al uitgekeerd.");
    await log(`${namen.length} ${namen.length === 1 ? "prijs" : "prijzen"} uitgekeerd${pot ? ` uit het deel van ${pot.houder}` : ""}: ${namen.join(", ")}`, door, "info",
      { actie: "prijzen.uitgekeerd" });
    return ok(`${namen.length} ${namen.length === 1 ? "prijs" : "prijzen"} gemarkeerd als uitgekeerd${pot ? " en uit de clanpot geboekt" : ""}.`);
  });
}

/** Leaderboard opnieuw beginnen (of alles weer tonen). Wist niets: alleen de datum vanaf wanneer het telt. */
export async function resetLeaderboard(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/winnaars", async (door) => {
    const reset = tekst(fd, "actie") === "reset";
    await schrijf(db().from("bot_settings").upsert({ key: "leaderboard_vanaf", value: reset ? new Date().toISOString() : "" }));
    await log(reset ? "Leaderboard opnieuw begonnen" : "Leaderboard toont weer alles", door);
    return ok(reset ? "Het leaderboard begint opnieuw." : "Alle winsten tellen weer mee.");
  });
}

/**
 * Events definitief wissen (testdata opruimen). Alleen de eigenaar. Uitslagen, inzendingen en teams
 * gaan mee (cascade); wat al in Discord staat blijft staan.
 */
export async function wisEvents(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async (door) => {
    if (tekst(fd, "bevestiging").toUpperCase() !== "WIS") return fout("Typ WIS om te bevestigen.", "bevestiging");
    const gekozen = fd.getAll("wis").map(String);
    const ids = (soort: string) => gekozen.filter((k) => k.startsWith(`${soort}:`)).map((k) => k.slice(soort.length + 1))
      .filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    const [events, bingos, stemmingen] = [ids("event"), ids("bingo"), ids("stem")];
    const aantal = events.length + bingos.length + stemmingen.length;
    if (!aantal) return fout("Vink aan wat je wilt wissen.");
    // Dezelfde sloten als bij gewoon verwijderen: eerst alles controleren, dan pas wissen.
    const namen: string[] = [];
    const bestanden: string[] = [];
    if (events.length) {
      const rijen = await schrijf<{ title: string; status: string; ends_at: string }[]>(db().from("events").select("title,status,starts_at,ends_at").in("id", events));
      const lopend = (rijen ?? []).find((e) => e.status !== "geannuleerd" && e.status !== "afgelopen" && Date.parse(e.ends_at) > Date.now());
      if (lopend) return fout(`${lopend.title} loopt nog of staat gepland. Annuleer het eerst.`);
      namen.push(...(rijen ?? []).map((e) => e.title));
      const foto = await schrijf<{ bestand: string | null }[]>(db().from("event_inzendingen").select("bestand").in("event_id", events));
      bestanden.push(...(foto ?? []).flatMap((f) => (f.bestand ? [f.bestand] : [])));
    }
    if (bingos.length) {
      const rijen = await schrijf<{ id: string; titel: string; status: string; achtergrond: string | null }[]>(db().from("bingos").select("id,titel,status,achtergrond").in("id", bingos));
      const teams = await schrijf<(Pick<BingoTeam, "kanalen"> & { bingo_id: string })[]>(db().from("bingo_teams").select("bingo_id,kanalen").in("bingo_id", bingos));
      for (const b of rijen ?? []) {
        if (b.status === "actief") return fout(`Stop ${b.titel} eerst.`);
        if ((teams ?? []).some((t) => t.bingo_id === b.id && heeftKanalen(t))) {
          return fout(`${b.titel} heeft nog teamkanalen. Verwijder die eerst bij de stap Kanalen.`);
        }
        const taak = await laatsteKanalenTaak(b.id);
        if (taak && ["wachtend", "bezig"].includes(taak.status)) return fout(`De bot is nog met de kanalen van ${b.titel} bezig.`);
        namen.push(b.titel);
        if (b.achtergrond) bestanden.push(b.achtergrond);
      }
      const foto = await schrijf<{ bestand: string | null }[]>(db().from("bingo_inzendingen").select("bestand").in("bingo_id", bingos));
      bestanden.push(...(foto ?? []).flatMap((f) => (f.bestand ? [f.bestand] : [])));
    }
    if (events.length) await schrijf(db().from("events").delete().in("id", events));
    if (bingos.length) await schrijf(db().from("bingos").delete().in("id", bingos));
    if (stemmingen.length) await schrijf(db().from("verzonden_berichten").delete().in("id", stemmingen));
    if (bestanden.length) await db().storage.from("bingo").remove(bestanden);
    await log(`${aantal} events definitief gewist`, door, "waarschuwing",
      { actie: "events.wissen", details: { namen, events, bingos, stemmingen } });
    return ok(`${aantal} gewist.`);
  }, vereisEigenaar);
}
