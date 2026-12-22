// Maakt src/lib/domein/emojis.json: gewone emoji met Nederlandse naam, zoekwoorden en :shortcodes:.
// Bron: emojibase-data (MIT, https://emojibase.dev). Alleen nodig om de lijst te vernieuwen:
//   npm pack emojibase-data && tar xzf emojibase-data-*.tgz && node scripts/maak-emojis.mjs package
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const MAX_VERSIE = 15; // nieuwere emoji kent nog niet elke telefoon
const bron = resolve(process.argv[2] ?? "package");
const lees = (pad) => JSON.parse(readFileSync(`${bron}/${pad}`, "utf8"));
const codes = ["joypixels", "github", "iamcal"].map((s) => lees(`en/shortcodes/${s}.json`));
const lijst = lees("nl/data.json")
  .filter((e) => e.group !== undefined && e.group !== 2 && e.version <= MAX_VERSIE)
  .sort((a, b) => a.order - b.order)
  .map((e) => [e.emoji, e.group, e.label, (e.tags ?? []).join(" "),
    [...new Set(codes.flatMap((c) => c[e.hexcode] ?? []))].join(" ")]);
writeFileSync(new URL("../src/lib/domein/emojis.json", import.meta.url),
  `[\n${lijst.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`);
console.log(`${lijst.length} emoji`);
