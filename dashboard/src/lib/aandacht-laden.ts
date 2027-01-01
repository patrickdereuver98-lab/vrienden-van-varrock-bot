import "server-only";

import * as data from "@/lib/data";
import { aandachtspunten, type Aandachtspunt } from "@/lib/domein/aandacht";
import { nietsGepland, statusNu } from "@/lib/domein/events";
import { teHogeRank, volgendeRankup } from "@/lib/domein/ranks";
import { vandaagLokaal } from "@/lib/domein/tijd";
import { botOnline, syncAchter } from "@/lib/status";

export const KANALEN_NODIG = ["events", "ranks", "gz", "bot_logs"];

/** Haalt alles op wat Overzicht en Verbindingen nodig hebben om "wat vraagt aandacht" te tonen. */
export async function laadAandacht(admin: boolean) {
  const [inst, status, leden, tiers, events, runs, wachtend, bingo, bingoId, drops, afvinken, prijzen, gewijzigd, teKoppelen, wiel, clanpot, bingos] = await Promise.all([
    data.instellingen(), data.botStatus(), data.leden(), data.rankTiers(), data.events(50), data.syncRuns(5),
    admin ? data.aantalWachtendeAanvragen() : Promise.resolve(0),
    data.aantalTeBeoordelen(),
    data.bingoMetTwijfel(), data.dropTwijfelPerEvent(),
    data.aantalRankupsAfTeVinken(), data.aantalPrijzenOpen(),
    data.recenteRankWijzigingen(),
    data.aantalNieuwTeKoppelen(),
    data.wielUitkeringen(),
    data.clanpotTwijfel(),
    data.bingos(),
  ]);
  const vandaag = vandaagLokaal();
  const teLaat = leden.filter((l) => l.status !== "verlaten")
    .filter((l) => (volgendeRankup(l, tiers)?.datum ?? "9999") <= vandaag);
  const laatsteSync = runs.find((r) => r.kind === "wom_sync" && r.status !== "bezig");
  const nu = new Date();
  const punten: Aandachtspunt[] = aandachtspunten({
    botOnline: botOnline(status),
    botOoitGezien: !!status,
    testmodus: inst.test_mode !== false,
    testkanaal: !!inst.channel_test,
    syncAchter: syncAchter(inst.last_wom_sync as string | null, Number(inst.sync_interval_minutes) || 1440),
    laatsteSyncMislukt: laatsteSync?.status === "fout" ? String(laatsteSync.details?.fout ?? "onbekende fout") : null,
    rankupsTeLaat: teLaat.length,
    kanalenZonderId: KANALEN_NODIG.filter((k) => !inst[`channel_${k}`]),
    wachtendeAanvragen: wachtend,
    eventsZonderUitslag: events
      .filter((e) => statusNu(e, nu) === "uitslag")
      .map((e) => ({ id: e.id, titel: e.title, type: e.type })),
    womSleutel: status?.wom_api_key ?? null,
    bingoTeBeoordelen: bingo,
    bingoId,
    dropTeBeoordelen: drops,
    rankupsAfvinken: afvinken,
    prijzenOpen: prijzen,
    wielUitkeringen: wiel,
    clanpotTwijfel: clanpot,
    teKoppelen,
    // Staan eventmeldingen uit, dan plant staff bewust niets.
    nietsGepland: inst.feature_events !== false && nietsGepland(events, bingos, nu),
    // Stil tenzij er iets nieuws is: alleen wie deze week een andere rank kreeg. De hele lijst staat bij Ranks.
    teHoog: leden.filter((l) => gewijzigd.has(l.id) && teHogeRank(l, tiers, vandaag)).length,
  });
  const komendeEvents = events
    .map((e) => ({ ...e, loopt: statusNu(e, nu) === "actief" }))
    .filter((e) => e.loopt || statusNu(e, nu) === "gepland")
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return {
    punten, inst, status, leden, tiers, komendeEvents, runs, teLaat, online: botOnline(status),
    tellers: { clanpot, afvinken, prijzen, bingo, drops: drops.reduce((n, d) => n + d.aantal, 0) },
  };
}
