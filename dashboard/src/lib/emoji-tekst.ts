import "server-only";

import { serverEmojis } from "@/lib/data";
import { shortcodeTabel, zetEmojisOm, type EmojiRij } from "@/lib/domein/emoji";
import lijst from "@/lib/domein/emojis.json";

const SHORTCODES = shortcodeTabel(lijst as EmojiRij[]);

/** Zet `:tada:` en `:eigenemoji:` in teksten om voordat ze worden opgeslagen of geplaatst. */
export async function metEmojis(teksten: string[]): Promise<string[]> {
  if (!teksten.some((t) => t.includes(":"))) return teksten;
  const eigen = await serverEmojis();
  return teksten.map((t) => zetEmojisOm(t, eigen, SHORTCODES).tekst);
}

export async function metEmoji(tekst: string): Promise<string> {
  return (await metEmojis([tekst]))[0];
}
