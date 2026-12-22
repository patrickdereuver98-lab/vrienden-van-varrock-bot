// Berichttemplates en polls (gelijk aan src/services/polls.py in de bot).

export const MAX_REACTIES = 20;
export const KANAAL_KEUZES = ["events", "gz", "welkom", "ranks", "bot_logs"] as const;

const EIGEN_EMOJI = /^<a?:[A-Za-z0-9_]{2,32}:\d{15,22}>$/;
// Precies één gewone emoji: cijfertoets (1️⃣), vlag of letter (🇳🇱), of een plaatje met huidskleur,
// samenstelling (🏴‍☠️) of regiovlag. Zonder de v-vlag, want oudere browsers kennen die niet.
const DEEL = String.raw`\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?`;
const GEWONE_EMOJI = new RegExp(
  String.raw`^(?:[0-9#*]\uFE0F?\u20E3|\p{Regional_Indicator}{1,2}|${DEEL}(?:[\u{E0020}-\u{E007F}]+|(?:\u200D${DEEL})*))$`, "u");
const VARIABELE = /\[([^[\]\n]{1,60})\]/g;

export type Template = {
  id: string; naam: string; soort: "poll" | "bericht"; inhoud: string; reacties: string[]; volgorde: number;
};

export type VerzondenBericht = {
  id: string; template_id: string | null; titel: string; soort: "poll" | "bericht"; kanaal: string;
  inhoud: string; reacties: string[]; channel_id: string | null; message_id: string | null;
  stemmen: Record<string, number> | null; geteld_op: string | null; door: string | null; created_at: string;
  /** Alleen bij een stemevent: de gekozen opties, voor de uitslag. */
  opties?: { emoji: string; naam: string; groep: string; metric: string | null }[] | null;
  event_start?: string | null; uitslag_op?: string | null; afgesloten_op?: string | null;
};

export function isEmoji(tekst: string): boolean {
  const t = tekst.trim();
  return EIGEN_EMOJI.test(t) || GEWONE_EMOJI.test(t);
}

/** Unieke [Variabelen] in volgorde van voorkomen. */
export function variabelen(inhoud: string): string[] {
  return [...new Set([...inhoud.matchAll(VARIABELE)].map((m) => m[1]))];
}

export function vulIn(inhoud: string, waarden: Record<string, string>): string {
  return inhoud.replace(VARIABELE, (heel, naam: string) => waarden[naam]?.trim() || heel);
}

/** Reacties uit een tekstveld: één emoji per regel of gescheiden door spaties. */
export function parseReacties(tekst: string): { reacties: string[]; fout: string | null } {
  const reacties = [...new Set(tekst.split(/\s+/).map((r) => r.trim()).filter(Boolean))];
  const fout = reacties.find((r) => !isEmoji(r));
  if (fout) return { reacties, fout: `"${fout}" is geen emoji. Gebruik bv. ✅ of <:naam:123456789012345678>.` };
  if (reacties.length > MAX_REACTIES) return { reacties, fout: `Maximaal ${MAX_REACTIES} reacties (limiet van Discord).` };
  return { reacties, fout: null };
}

/** Optie-regels uit de tekst: regels die met een emoji beginnen en geen kopje zijn. Handig als voorstel. */
export function stelReactiesVoor(inhoud: string): string[] {
  const gevonden: string[] = [];
  for (const regel of inhoud.split("\n")) {
    const m = /^(<a?:[A-Za-z0-9_]{2,32}:\d{15,22}>|\S{1,16})\s+(.+)$/.exec(regel.trim());
    if (!m || !isEmoji(m[1]) || m[2].includes("**") || m[2].endsWith("?") || m[2].endsWith(":")) continue;
    if (!gevonden.includes(m[1])) gevonden.push(m[1]);
  }
  return gevonden.slice(0, MAX_REACTIES);
}

/** Id van een eigen emoji, voor het plaatje in de voorvertoning. */
export function emojiId(tekst: string): string | null {
  return /^<a?:[A-Za-z0-9_]+:(\d+)>$/.exec(tekst.trim())?.[1] ?? null;
}

/** Stemmen in volgorde van de poll, met de winnaar(s). */
export function uitslag(b: Pick<VerzondenBericht, "reacties" | "stemmen">) {
  if (!b.stemmen) return null;
  const rijen = b.reacties.map((r) => ({ emoji: r, stemmen: b.stemmen?.[r] ?? 0 }));
  const max = Math.max(0, ...rijen.map((r) => r.stemmen));
  return { rijen, totaal: rijen.reduce((s, r) => s + r.stemmen, 0), max };
}
