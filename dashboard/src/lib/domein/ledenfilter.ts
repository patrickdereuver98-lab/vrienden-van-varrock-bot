// Filters op de ledenlijst: zuiver, zodat de browser ze bij elke toetsaanslag kan toepassen.
import { plusDagen } from "./tijd";
import { bevatAlles, eenVan, jaNee, parseZoek } from "./zoek";

export type LidRij = {
  id: string; rsn: string | null; oudeNamen: string[]; discord: string | null; gekoppeld: boolean; status: string;
  rank: string | null; rankVolgorde: number | null; vast: boolean; teHoog: boolean;
  niveau: "beginner" | "midgame" | "endgame" | null; niveauEigen: boolean; niveauVolgorde: number | null;
  join: string | null; dagen: number | null;
  /** XP in de laatste 30 dagen volgens WOM; null = onbekend of nog niet opgehaald. */
  xp30: number | null; volgendeRank: string | null; volgendeDatum: string | null;
};

/** `status` leeg = in de clan. */
export type LedenFilter = { q: string; status: string; rank: string; discord: string; aandacht: string };

export const FILTER_KEUZES: { naam: Exclude<keyof LedenFilter, "q">; label: string; leeg: string; opties: { waarde: string; label: string }[] }[] = [
  { naam: "status", label: "Status", leeg: "In de clan", opties: [{ waarde: "vertrokken", label: "Vertrokken" }, { waarde: "alle", label: "Iedereen" }] },
  { naam: "rank", label: "Rank", leeg: "Alle ranks", opties: [] },
  { naam: "discord", label: "Discord", leeg: "Discord: alle", opties: [{ waarde: "ja", label: "Met Discord" }, { waarde: "nee", label: "Zonder Discord" }] },
  { naam: "aandacht", label: "Aandacht", leeg: "Aandacht: alles", opties: [
    { waarde: "tehoog", label: "Rank te hoog" }, { waarde: "binnenkort", label: "Rank-up binnen 14 dagen" }, { waarde: "geenjoin", label: "Geen join-datum" },
    { waarde: "stil", label: "Geen XP in 30 dagen" }] },
];

/** Oude links (?status=koppeling_nodig, ?status=verlaten, ?tehoog=ja) blijven werken. */
export function filterUitParams(p: Record<string, string | undefined>): LedenFilter {
  const geenDiscord = /^koppel/.test(p.status ?? "");
  const status = /^(verlaten|vertrokken|weg)$/.test(p.status ?? "") ? "vertrokken" : p.status === "alle" ? "alle" : "";
  return {
    q: p.q ?? "", status, rank: p.rank ?? "",
    discord: geenDiscord ? "nee" : p.discord ?? "",
    aandacht: p.aandacht ?? (p.tehoog && jaNee(p.tehoog) ? "tehoog" : ""),
  };
}

export function filterLeden(rijen: LidRij[], f: LedenFilter, vandaag: string): LidRij[] {
  const zoek = parseZoek(f.q, ["rank", "discord"]);
  const grens = plusDagen(vandaag, 14);
  const discord = jaNee(f.discord);
  return rijen.filter((r) => (f.status === "alle" || (f.status === "vertrokken") === (r.status === "verlaten"))
    && bevatAlles(zoek.tekst, [r.rsn, r.discord, ...r.oudeNamen])
    && eenVan(zoek.filters.rank, r.rank)
    && (!f.rank || r.rank === f.rank)
    && (discord == null || r.gekoppeld === discord)
    && (!zoek.filters.discord || r.gekoppeld === jaNee(zoek.filters.discord[0]))
    && (f.aandacht !== "tehoog" || r.teHoog)
    && (f.aandacht !== "geenjoin" || !r.join)
    && (f.aandacht !== "stil" || r.xp30 === 0)
    && (f.aandacht !== "binnenkort" || (!r.vast && !!r.volgendeDatum && r.volgendeDatum <= grens)));
}
