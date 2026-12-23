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
export type LedenFilter = {
  q: string; status: string; rank: string; discord: string; aandacht: string;
  /** Zoekvelden onder de kolomkoppen. */
  naam: string; volgende: string; dnaam: string; niveau: string; dagen: string; join: string; stand: string;
};

export const STATUS_LABEL: Record<string, string> = { actief: "actief", koppeling_nodig: "geen Discord", verlaten: "vertrokken" };

export const LEEG_FILTER: LedenFilter = {
  q: "", status: "", rank: "", discord: "", aandacht: "", naam: "", volgende: "", dnaam: "", niveau: "", dagen: "", join: "", stand: "",
};

export const FILTER_KEUZES: { naam: "status" | "rank" | "discord" | "aandacht"; label: string; leeg: string; opties: { waarde: string; label: string }[] }[] = [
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
    naam: p.naam ?? "", volgende: p.volgende ?? "", dnaam: p.dnaam ?? "", niveau: p.niveau ?? "", dagen: p.dagen ?? "", join: p.join ?? "", stand: p.stand ?? "",
  };
}

/** "100" = minstens 100 dagen, ">100" = meer dan 100, "<30" = minder dan 30. Onleesbaar (nog aan het typen) filtert niet. */
function pastDagen(invoer: string, dagen: number | null): boolean {
  const m = /^\s*([<>])?\s*=?\s*(\d+)\s*$/.exec(invoer);
  if (!m) return true;
  if (dagen == null) return false;
  const grens = Number(m[2]);
  return m[1] === "<" ? dagen < grens : m[1] === ">" ? dagen > grens : dagen >= grens;
}

/** Begint de waarde met wat er getypt is (hoofdletters maken niet uit)? Leeg = alles. */
const begintMet = (invoer: string, waarde: string | null) =>
  !invoer.trim() || !!waarde?.toLowerCase().startsWith(invoer.trim().toLowerCase());

export function filterLeden(rijen: LidRij[], f: LedenFilter, vandaag: string): LidRij[] {
  const zoek = parseZoek(f.q, ["rank", "discord"]);
  const grens = plusDagen(vandaag, 14);
  const discord = jaNee(f.discord);
  return rijen.filter((r) => (f.status === "alle" || (f.status === "vertrokken") === (r.status === "verlaten"))
    && bevatAlles(zoek.tekst, [r.rsn, r.discord, ...r.oudeNamen])
    && eenVan(zoek.filters.rank, r.rank)
    && begintMet(f.rank, r.rank)
    && bevatAlles(parseZoek(f.naam, []).tekst, [r.rsn, ...r.oudeNamen])
    && bevatAlles(parseZoek(f.dnaam, []).tekst, [r.discord])
    && begintMet(f.niveau, r.niveau)
    && (f.volgende.trim().toLowerCase() === "nu"
      ? !!r.volgendeDatum && r.volgendeDatum <= vandaag : begintMet(f.volgende, r.volgendeRank))
    && pastDagen(f.dagen, r.dagen)
    // Zoals in de tabel getoond (dd-mm-jjjj), dus "2026" of "-03-" werkt.
    && bevatAlles(parseZoek(f.join, []).tekst, [r.join && r.join.split("-").reverse().join("-")])
    && begintMet(f.stand, STATUS_LABEL[r.status] ?? r.status)
    && (discord == null || r.gekoppeld === discord)
    && (!zoek.filters.discord || r.gekoppeld === jaNee(zoek.filters.discord[0]))
    && (f.aandacht !== "tehoog" || r.teHoog)
    && (f.aandacht !== "geenjoin" || !r.join)
    && (f.aandacht !== "stil" || r.xp30 === 0)
    && (f.aandacht !== "binnenkort" || (!r.vast && !!r.volgendeDatum && r.volgendeDatum <= grens)));
}
