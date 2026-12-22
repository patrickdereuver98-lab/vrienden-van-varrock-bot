// Gewone (unicode) en eigen server-emoji: zoeken voor de kiezer en :naam: omzetten. Puur.
// De lijst zelf (emojis.json) is groot en wordt pas geladen als iemand hem nodig heeft.

import { normaliseer } from "./zoek";

/** [emoji, groep, Nederlandse naam, zoekwoorden, shortcodes] zoals in emojis.json. */
export type EmojiRij = [string, number, string, string, string];

export const EMOJI_GROEPEN: { groep: number; label: string }[] = [
  { groep: 0, label: "Smileys" }, { groep: 1, label: "Mensen en handen" }, { groep: 3, label: "Dieren en natuur" },
  { groep: 4, label: "Eten en drinken" }, { groep: 5, label: "Reizen en weer" }, { groep: 6, label: "Activiteiten en feest" },
  { groep: 7, label: "Voorwerpen" }, { groep: 8, label: "Symbolen" }, { groep: 9, label: "Vlaggen" },
];

/** Wat je in aankondigingen het vaakst gebruikt; staat bovenaan de kiezer. */
export const VEELGEBRUIKT = ["🎉", "🏆", "⚔️", "🔥", "📣", "🎁", "💰", "🗓️", "⏰", "📍", "🥇", "🥈", "🥉", "👑", "💪", "🐉", "💀", "🎯", "✅", "❌",
  "👋", "😂", "😍", "❤️", "👀", "🙌", "1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];

const EIGEN = /^<a?:([A-Za-z0-9_]{2,32}):\d{15,22}>$/;

/** Naam van een eigen emoji (`<:naam:id>`), of een lege tekst. */
export function eigenNaam(emoji: string): string {
  return EIGEN.exec(emoji)?.[1] ?? "";
}

/** Gewone emoji die bij de zoekterm passen: namen die ermee beginnen eerst. */
export function zoekEmoji(zoek: string, lijst: EmojiRij[], max = 120): EmojiRij[] {
  const woorden = normaliseer(zoek.replace(/:/g, " ")).split(" ").filter(Boolean);
  if (!woorden.length) return [];
  const score = (r: EmojiRij) => {
    const naam = normaliseer(r[2]);
    if (naam.startsWith(woorden[0])) return 0;
    return `${naam} ${normaliseer(r[3])}`.split(" ").includes(woorden[0]) ? 1 : 2;
  };
  return lijst
    .filter((r) => {
      const hooi = normaliseer(`${r[2]} ${r[3]} ${r[4]}`);
      return woorden.every((w) => hooi.includes(w));
    })
    .map((r) => ({ r, s: score(r) })).sort((a, b) => a.s - b.s).slice(0, max).map((x) => x.r);
}

/** Shortcode → emoji, bv. "tada" → 🎉. */
export function shortcodeTabel(lijst: EmojiRij[]): Map<string, string> {
  const uit = new Map<string, string>();
  for (const r of lijst) for (const c of r[4].split(" ")) if (c && !uit.has(c)) uit.set(c, r[0]);
  return uit;
}

// Niet het begin van `<:naam:id>` en niet midden in een tijd zoals 20:30:00.
const NAAM = /(?<!<|<a|\d):([A-Za-z0-9_+-]{2,40}):(?!\d)/g;

/**
 * `:naam:` in een tekst omzetten naar wat Discord echt toont. De Discord-app doet dat zelf terwijl je
 * typt, maar een bericht van de bot blijft letterlijk `:tada:`. Eigen server-emoji gaan voor.
 * `onbekend` = namen die geen emoji zijn, om te kunnen waarschuwen.
 */
export function zetEmojisOm(tekst: string, serverEmojis: string[], shortcodes: Map<string, string>) {
  const eigen = new Map(serverEmojis.map((e) => [eigenNaam(e).toLowerCase(), e]));
  const onbekend = new Set<string>();
  const uit = tekst.replace(NAAM, (heel, naam: string) => {
    const gevonden = eigen.get(naam.toLowerCase()) ?? shortcodes.get(naam.toLowerCase());
    if (!gevonden) onbekend.add(heel);
    return gevonden ?? heel;
  });
  return { tekst: uit, onbekend: [...onbekend] };
}
