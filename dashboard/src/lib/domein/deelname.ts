// Wie deed aan welk event mee? Bouwt dat op uit wat er per soort event bewaard wordt. Puur rekenwerk.
// Van events van vóór 28-12-2026 is alleen de top 3 bekend, dus de lijst kan onvolledig zijn.
import type { Winnaar } from "./leaderboard";
import { normaliseerRsn } from "./osrs";

export type LidNamen = {
  id: string; discord_id: string | null; status: string; member_accounts: { rsn: string }[] | null;
};
export type OudeNaam = { member_id: string; oude_rsn: string; gewijzigd_op: string };
export type Meegedaan = { soort: string; titel: string; datum: string };

export type DeelnameBron = {
  events: { id: string; type: string; title: string; status: string; starts_at: string; ends_at: string; final_standings: unknown }[];
  /** "Ik doe mee" onder een eigen event. */
  aanmeldingen: { event_id: string; discord_id: string }[];
  /** Goedgekeurde drops. */
  drops: { event_id: string; member_id: string | null; discord_id: string | null }[];
  bingos: { titel: string; gestart_op: string | null; geeindigd_op: string | null; status: string; bingo_teams: { leden: string[] | null }[] | null }[];
};

/**
 * Bij wie hoorde een RSN op een bepaald moment? Uitslagen staan op de naam van toen: wie die naam daarna heeft
 * ingeruild had hem toen, anders is het de huidige eigenaar. Geef ook vertrokken leden mee, anders schuift hun
 * uitslag door naar een ander.
 */
export function naamEigenaar(leden: LidNamen[], oudeNamen: OudeNaam[]): (rsn: string, toen: string) => string | undefined {
  const eigenaar = new Map<string, string>();
  for (const l of [...leden].sort((a, b) => Number(a.status === "verlaten") - Number(b.status === "verlaten"))) {
    for (const a of l.member_accounts ?? []) {
      const sleutel = normaliseerRsn(a.rsn);
      if (!eigenaar.has(sleutel)) eigenaar.set(sleutel, l.id);
    }
  }
  const wissels = [...oudeNamen].sort((a, b) => Date.parse(a.gewijzigd_op) - Date.parse(b.gewijzigd_op));
  return (rsn, toen) => {
    const sleutel = normaliseerRsn(rsn);
    return wissels.find((o) => normaliseerRsn(o.oude_rsn) === sleutel && Date.parse(o.gewijzigd_op) >= Date.parse(toen))?.member_id
      ?? eigenaar.get(sleutel);
  };
}

function deelnemersUit(stand: unknown): string[] {
  if (!Array.isArray(stand)) return [];
  return (stand as { rsn?: unknown; gained?: unknown }[]).flatMap((r) =>
    (typeof r?.rsn === "string" && Number(r.gained) > 0 ? [r.rsn] : []));
}

/** Per lid de events waar het aan meedeed, nieuwste eerst. Geplande en geannuleerde events tellen niet. */
export function deelnamePerLid(
  bron: DeelnameBron, winnaars: Winnaar[], leden: LidNamen[], oudeNamen: OudeNaam[], nu: Date = new Date(),
): Map<string, Meegedaan[]> {
  const vanNaam = naamEigenaar(leden, oudeNamen);
  const vanDiscord = new Map(leden.flatMap((l) => (l.discord_id ? [[l.discord_id, l.id] as const] : [])));
  const perEvent = new Map(bron.events
    .filter((e) => e.status !== "geannuleerd" && e.status !== "annuleren" && new Date(e.starts_at) <= nu).map((e) => [e.id, e]));
  const wie = new Map<string, Set<string>>();
  const erbij = (eventId: string | undefined, lidId: string | null | undefined) => {
    if (!eventId || !lidId || !perEvent.has(eventId)) return;
    wie.set(eventId, (wie.get(eventId) ?? new Set()).add(lidId));
  };
  for (const e of perEvent.values()) {
    // In een drop-stand kan een Discord-naam staan; daar tellen de inzendingen zelf.
    if (e.type !== "DROP") for (const rsn of deelnemersUit(e.final_standings)) erbij(e.id, vanNaam(rsn, e.ends_at));
  }
  for (const w of winnaars) if (w.event_type !== "BINGO" && w.event_type !== "DROP") erbij(w.event_id, vanNaam(w.rsn, w.geeindigd_op));
  for (const a of bron.aanmeldingen) erbij(a.event_id, vanDiscord.get(a.discord_id));
  for (const d of bron.drops) erbij(d.event_id, d.member_id ?? vanDiscord.get(d.discord_id ?? ""));

  const uit = new Map<string, Meegedaan[]>();
  const voeg = (lidId: string, m: Meegedaan) => uit.set(lidId, [...(uit.get(lidId) ?? []), m]);
  for (const [eventId, ids] of wie) {
    const e = perEvent.get(eventId)!;
    for (const id of ids) voeg(id, { soort: e.type, titel: e.title, datum: e.starts_at });
  }
  for (const b of bron.bingos) {
    // Een bingo die uit de uitslagen is gehaald (test) heeft geen einddatum meer.
    if (!b.gestart_op || (b.status !== "actief" && !b.geeindigd_op)) continue;
    const ids = new Set((b.bingo_teams ?? []).flatMap((t) => t.leden ?? []).flatMap((d) => vanDiscord.get(d) ?? []));
    for (const id of ids) voeg(id, { soort: "BINGO", titel: b.titel, datum: b.gestart_op });
  }
  for (const lijst of uit.values()) lijst.sort((a, b) => Date.parse(b.datum) - Date.parse(a.datum));
  return uit;
}
