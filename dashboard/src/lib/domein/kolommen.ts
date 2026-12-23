// Indeling van de ledentabel: welke kolommen, in welke volgorde en hoe breed. Zuiver, dus getest.

export type KolomId = "rsn" | "rank" | "volgende" | "discord" | "niveau" | "dagen" | "join" | "status";

export const KOLOMMEN: Record<KolomId, string> = {
  rsn: "RSN", rank: "Rank", volgende: "Volgende rank", discord: "Discord", niveau: "Niveau", dagen: "Dagen",
  join: "Join-datum", status: "Status",
};

export type Indeling = { volgorde: KolomId[]; verborgen: KolomId[]; breedtes: Partial<Record<KolomId, number>> };

export const STANDAARD: Indeling = {
  volgorde: ["rsn", "rank", "volgende", "discord", "niveau", "dagen", "join", "status"],
  verborgen: ["join", "status"], breedtes: {},
};

export const MIN_BREEDTE = 80;
const bestaat = (id: unknown): id is KolomId => typeof id === "string" && Object.hasOwn(KOLOMMEN, id);

/** Leest wat er bewaard is; kapotte of verouderde invoer valt terug op de standaard. RSN staat altijd vooraan. */
export function leesIndeling(tekst: string | null): Indeling {
  let ruw: Partial<Indeling> | null = null;
  try { ruw = tekst ? JSON.parse(tekst) : null; } catch { /* kapot: standaard */ }
  if (!ruw || !Array.isArray(ruw.volgorde) || !Array.isArray(ruw.verborgen)) return STANDAARD;
  const bewaard = [...new Set(ruw.volgorde.filter(bestaat))];
  const volgorde: KolomId[] = ["rsn", ...bewaard.filter((k) => k !== "rsn"),
    ...STANDAARD.volgorde.filter((k) => k !== "rsn" && !bewaard.includes(k))];
  const breedtes = Object.fromEntries(Object.entries(ruw.breedtes ?? {})
    .filter(([k, v]) => bestaat(k) && typeof v === "number" && v >= MIN_BREEDTE && v <= 800));
  return { volgorde, verborgen: ruw.verborgen.filter((k) => bestaat(k) && k !== "rsn"), breedtes };
}

/** Zet `van` op de plek van `naar`. RSN blijft vooraan. */
export function verplaats(volgorde: KolomId[], van: KolomId, naar: KolomId): KolomId[] {
  if (van === naar || van === "rsn" || naar === "rsn") return volgorde;
  const doel = volgorde.indexOf(naar);
  const zonder = volgorde.filter((k) => k !== van);
  return [...zonder.slice(0, doel), van, ...zonder.slice(doel)];
}
