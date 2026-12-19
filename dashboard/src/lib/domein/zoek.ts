// Zoeken met filters, zoals in Discord of GitHub: vrije tekst plus `sleutel:waarde`.
// Voorbeelden: `rank:warden discord:nee`, `status:koppelen jad`, `"mr harkie"`, `dagen:>365`.

export type Zoekopdracht = { tekst: string[]; filters: Record<string, string[]> };

/** Splitst een zoekopdracht in losse woorden en filters. Aanhalingstekens houden woorden bij elkaar. */
export function parseZoek(invoer: string | null | undefined, sleutels: readonly string[]): Zoekopdracht {
  const uit: Zoekopdracht = { tekst: [], filters: {} };
  const delen = (invoer ?? "").match(/(?:[^\s"]+:)?"[^"]*"|\S+/g) ?? [];
  for (const deel of delen) {
    const m = deel.match(/^([a-z]+):(.*)$/i);
    if (m && sleutels.includes(m[1].toLowerCase()) && m[2]) {
      const sleutel = m[1].toLowerCase();
      (uit.filters[sleutel] ??= []).push(normaliseer(m[2].replace(/"/g, "")));
    } else {
      const woord = normaliseer(deel.replace(/"/g, ""));
      if (woord) uit.tekst.push(woord);
    }
  }
  return uit;
}

/** Kleine letters, en spaties/underscores/streepjes/apostrofs gelijk (zoals RSN's in OSRS). */
export function normaliseer(s: string | null | undefined): string {
  return (s ?? "").toLowerCase().replace(/['’]/g, "").replace(/[\s_-]+/g, " ").trim();
}

/** Komt elk zoekwoord ergens in een van de velden voor? */
export function bevatAlles(woorden: string[], velden: (string | null | undefined)[]): boolean {
  const hooi = velden.map(normaliseer);
  return woorden.every((w) => hooi.some((h) => h.includes(w)));
}

/** Getalfilter: "365", ">365", ">=365", "<30", "30-90". */
export function getalPast(filter: string, waarde: number | null): boolean {
  if (waarde == null) return false;
  const bereik = filter.match(/^(\d+)\s*(?:-|\.\.)\s*(\d+)$/);
  if (bereik) return waarde >= Number(bereik[1]) && waarde <= Number(bereik[2]);
  const m = filter.match(/^(>=|<=|>|<|=)?\s*(\d+)$/);
  if (!m) return false;
  const n = Number(m[2]);
  switch (m[1]) {
    case ">": return waarde > n;
    case ">=": return waarde >= n;
    case "<": return waarde < n;
    case "<=": return waarde <= n;
    default: return waarde === n;
  }
}

/** Ja/nee-filter: ja, nee, yes, no, true, false, 1, 0. Onbekend = geen filter. */
export function jaNee(filter: string): boolean | null {
  if (/^(ja|j|yes|y|true|1|wel)$/.test(filter)) return true;
  if (/^(nee|n|no|false|0|geen|niet)$/.test(filter)) return false;
  return null;
}

/** Past een waarde bij een van de filterwaarden? Prefix telt ook ("koppel" past op "koppeling nodig"). */
export function eenVan(filters: string[] | undefined, waarde: string | null | undefined, aliassen: Record<string, string> = {}): boolean {
  if (!filters?.length) return true;
  const w = normaliseer(waarde);
  return filters.some((f) => {
    const doel = normaliseer(aliassen[f] ?? f);
    return w === doel || w.startsWith(doel);
  });
}

/** Zoektekst plus de gekozen filters uit de URL (?status=actief) als één zoekopdracht. */
export function zoekUitParams(p: Record<string, string | undefined>, sleutels: readonly string[]): string {
  const delen = [p.q ?? ""];
  // Waarden met een spatie (bv. een naam) tussen aanhalingstekens, anders vallen ze uiteen.
  for (const s of sleutels) if (p[s]) delen.push(/\s/.test(p[s]!) ? `${s}:"${p[s]!.replace(/"/g, "")}"` : `${s}:${p[s]}`);
  return delen.join(" ").trim();
}
