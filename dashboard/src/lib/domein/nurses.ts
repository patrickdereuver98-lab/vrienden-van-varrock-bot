// Nurses zijn alts. Elke nurse is een eigen lid (eigen RSN, eigen join-datum) en kan aan het
// main-account van dezelfde speler hangen (`members.main_member_id`). Puur rekenwerk.

export const NURSE_RANK = "Nurse";

/** nurse (member_id) → main (member_id) */
export type MainKoppelingen = ReadonlyMap<string, string>;

export type LidVoorNurse = { id: string; rsn: string | null; current_rank: string | null; status: string };

/** Mag dit lid aan deze main? Geeft de reden waarom niet, of null als het mag. */
export function controleerMain(nurse: LidVoorNurse, main: LidVoorNurse | null, koppelingen: MainKoppelingen): string | null {
  const naam = main?.rsn ?? "Dit lid";
  if (nurse.current_rank !== NURSE_RANK) return "Alleen een lid met de rank Nurse kan aan een main.";
  if (!main) return "Deze RSN staat niet in de ledenlijst. Kies een naam uit de lijst.";
  if (main.id === nurse.id) return "Een nurse kan niet zijn eigen main zijn. Kies een ander account.";
  if (main.current_rank === NURSE_RANK || koppelingen.has(main.id)) return `${naam} is zelf een nurse. Kies het main-account.`;
  if (main.status === "verlaten") return `${naam} zit niet meer in de clan. Kies een actief lid.`;
  return null;
}

/** Leden die je als main kunt kiezen, op naam. */
export function mogelijkeMains<L extends LidVoorNurse>(leden: L[], koppelingen: MainKoppelingen): L[] {
  return leden
    .filter((l) => l.rsn && l.status !== "verlaten" && l.current_rank !== NURSE_RANK && !koppelingen.has(l.id))
    .sort((a, b) => a.rsn!.localeCompare(b.rsn!, "nl"));
}

export type NurseRij<L> = { nurse: L; main: L | null };

/** Alle nurses in de clan met hun main; wie nog geen main heeft (of een vertrokken main) staat bovenaan. */
export function nurseRijen<L extends LidVoorNurse>(leden: L[], koppelingen: MainKoppelingen): NurseRij<L>[] {
  const perId = new Map(leden.map((l) => [l.id, l]));
  const orde = (r: NurseRij<L>) => (!r.main ? 0 : r.main.status === "verlaten" ? 1 : 2);
  return leden
    .filter((l) => l.current_rank === NURSE_RANK && l.status !== "verlaten")
    .map((nurse) => ({ nurse, main: perId.get(koppelingen.get(nurse.id) ?? "") ?? null }))
    .sort((a, b) => orde(a) - orde(b) || (a.nurse.rsn ?? "").localeCompare(b.nurse.rsn ?? "", "nl"));
}
