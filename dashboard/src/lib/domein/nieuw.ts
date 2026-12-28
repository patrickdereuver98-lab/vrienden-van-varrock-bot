// De eerste 30 dagen van een nieuw lid: wie is er nieuw, wat is er al geregeld en wie is hun maatje.
import type { Meegedaan } from "./deelname";
import { NURSE_RANK } from "./nurses";
import { dagenTussen } from "./tijd";

export const NIEUW_DAGEN = 30;

export type LidVoorNieuw = {
  id: string; rsn: string | null; discord_id: string | null; status: string; current_rank: string | null; joined_clan_at: string | null;
};
export type NieuwRij<L> = { lid: L; dagen: number; meegedaan: Meegedaan[]; maatje: L | null };

const isNieuw = (l: LidVoorNieuw, vandaag: string) => {
  if (l.status === "verlaten" || l.current_rank === NURSE_RANK || !l.joined_clan_at) return false;
  const dagen = dagenTussen(l.joined_clan_at, vandaag);
  return dagen >= 0 && dagen <= NIEUW_DAGEN;
};

/** Nieuwe leden, nieuwste eerst. Nurses zijn alts en tellen niet mee. */
export function nieuweLeden<L extends LidVoorNieuw>(
  leden: L[], deelname: ReadonlyMap<string, Meegedaan[]>, maatjes: ReadonlyMap<string, string>, vandaag: string,
): NieuwRij<L>[] {
  const perId = new Map(leden.map((l) => [l.id, l]));
  return leden.filter((l) => isNieuw(l, vandaag)).map((lid) => ({
    lid, dagen: dagenTussen(lid.joined_clan_at!, vandaag),
    // Alleen wat na het joinen begon: iemand kan eerder ook al lid zijn geweest.
    meegedaan: (deelname.get(lid.id) ?? []).filter((m) => m.datum.slice(0, 10) >= lid.joined_clan_at!.slice(0, 10)),
    maatje: perId.get(maatjes.get(lid.id) ?? "") ?? null,
  })).sort((a, b) => a.dagen - b.dagen || (a.lid.rsn ?? "").localeCompare(b.lid.rsn ?? "", "nl"));
}

/** Wie je als maatje kunt kiezen: leden die er al langer zijn. */
export function mogelijkeMaatjes<L extends LidVoorNieuw>(leden: L[], vandaag: string): L[] {
  return leden.filter((l) => l.rsn && l.status !== "verlaten" && l.current_rank !== NURSE_RANK && !isNieuw(l, vandaag))
    .sort((a, b) => a.rsn!.localeCompare(b.rsn!, "nl"));
}

/** Mag dit lid het maatje zijn? Geeft de reden waarom niet, of null als het mag. */
export function maatjeProbleem(lid: LidVoorNieuw, maatje: LidVoorNieuw | null): string | null {
  if (!maatje) return "Deze RSN staat niet in de ledenlijst. Kies een naam uit de lijst.";
  if (maatje.id === lid.id) return "Iemand kan niet zijn eigen maatje zijn.";
  if (maatje.status === "verlaten") return `${maatje.rsn ?? "Dit lid"} zit niet meer in de clan.`;
  if (maatje.current_rank === NURSE_RANK) return `${maatje.rsn ?? "Dit account"} is een alt. Kies het main-account.`;
  return null;
}
