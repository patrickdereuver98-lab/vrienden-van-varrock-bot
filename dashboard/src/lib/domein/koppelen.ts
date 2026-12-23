// Discord aan RSN koppelen: suggesties van de bot (services/koppel_match.py) ordenen en zoeken in de ledenlijst.
import { normaliseerRsn } from "./osrs";

/** Vanaf deze score is een match sterk. Gelijk aan STERK in koppel_match.py. */
export const STERK = 85;

export type DiscordLid = { discord_id: string; naam: string; weergavenaam: string; server_sinds: string | null };
export type KoppelVoorstel = { member_id: string; discord_id: string; score: number; reden: string };
export type KoppelVooraf = { discord_id: string; rsn: string; door: string | null; created_at: string };

type Clanlid = {
  id: string; rsn: string | null; discord_id: string | null; status: string; current_rank: string | null; joined_clan_at: string | null;
};
export type KoppelRij<L> = { lid: L; suggesties: { discord: DiscordLid; score: number; reden: string; sterk: boolean }[] };

/** Nurses zijn alts en hangen aan hun main, niet aan Discord. */
export const zoektKoppeling = (l: Clanlid): boolean =>
  !l.discord_id && l.status !== "verlaten" && l.current_rank !== "Nurse" && !!l.rsn;

/** Discord-leden die nog aan niemand gekoppeld zijn. */
export function vrijeDiscord(discord: DiscordLid[], leden: Pick<Clanlid, "discord_id">[]): DiscordLid[] {
  const bezet = new Set(leden.map((l) => l.discord_id).filter(Boolean));
  return discord.filter((d) => !bezet.has(d.discord_id))
    .sort((a, b) => a.weergavenaam.localeCompare(b.weergavenaam, "nl"));
}

/** Leden zonder Discord met hun suggesties: beste match bovenaan, daarna wie het laatst in de clan kwam. */
export function koppelRijen<L extends Clanlid>(leden: L[], voorstellen: KoppelVoorstel[], vrij: DiscordLid[]): KoppelRij<L>[] {
  const perDiscord = new Map(vrij.map((d) => [d.discord_id, d]));
  const perLid = new Map<string, KoppelRij<L>["suggesties"]>();
  for (const v of [...voorstellen].sort((a, b) => b.score - a.score)) {
    const discord = perDiscord.get(v.discord_id);
    if (!discord) continue; // net gekoppeld of uit de server
    perLid.set(v.member_id, [...(perLid.get(v.member_id) ?? []), { discord, score: v.score, reden: v.reden, sterk: v.score >= STERK }]);
  }
  return leden.filter(zoektKoppeling)
    .map((lid) => ({ lid, suggesties: perLid.get(lid.id) ?? [] }))
    .sort((a, b) => (b.suggesties[0]?.score ?? 0) - (a.suggesties[0]?.score ?? 0)
      || (b.lid.joined_clan_at ?? "").localeCompare(a.lid.joined_clan_at ?? "")
      || a.lid.rsn!.localeCompare(b.lid.rsn!, "nl"));
}

/** Zo staat iemand in de keuzelijst: "Piet (@piet123)". De gebruikersnaam is uniek, de bijnaam niet. */
export const discordLabel = (d: DiscordLid): string => `${d.weergavenaam} (@${d.naam})`;

/** Wat staff intypte terugzoeken: het label uit de lijst, een gebruikersnaam, een ID of een unieke bijnaam. */
export function zoekDiscord(invoer: string, discord: DiscordLid[]): DiscordLid | null {
  const t = invoer.trim().toLowerCase();
  if (!t) return null;
  const gebruiker = t.replace(/^@/, "");
  const precies = discord.find((d) => discordLabel(d).toLowerCase() === t || d.naam.toLowerCase() === gebruiker || d.discord_id === t);
  if (precies) return precies;
  const bijnaam = discord.filter((d) => d.weergavenaam.toLowerCase() === t);
  return bijnaam.length === 1 ? bijnaam[0] : null;
}

/** Foutmelding, of null als dit een RSN kan zijn. Zelfde regel als koppel_door_staff in de bot. */
export const rsnProbleem = (rsn: string): string | null =>
  /^[a-z0-9][a-z0-9 _-]{0,11}$/i.test(rsn) && normaliseerRsn(rsn) ? null : "Een RSN is hooguit 12 letters, cijfers, spaties of streepjes.";
