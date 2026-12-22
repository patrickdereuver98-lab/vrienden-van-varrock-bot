import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Vangt een kolom die niet in db/schema.sql staat (zoals members.rsn): typecheck ziet dat niet.
const map = join(__dirname, "../..");
const schema = readFileSync(join(map, "../../db/schema.sql"), "utf8");

const kolommen = new Map<string, Set<string>>();
const voegToe = (t: string, c: string) => (kolommen.get(t) ?? kolommen.set(t, new Set()).get(t)!).add(c);
for (const [, t, body] of schema.matchAll(/create table if not exists public\.(\w+)\s*\(([\s\S]*?)\n\);/g)) {
  for (const [, c] of body.matchAll(/^\s*(\w+)\s+[a-z]/gm)) voegToe(t, c);
}
for (const [, t, c] of schema.matchAll(/alter table (?:if exists )?public\.(\w+)\s+add column if not exists (\w+)/g)) voegToe(t, c);

/** "a,b,tabel(c,d)" → fouten per onbekende kolom. */
function controleer(tabel: string, keuze: string, fouten: string[]) {
  let diep = 0;
  let deel = "";
  for (const teken of `${keuze},`) {
    if (teken === "(") diep++;
    if (teken === ")") diep--;
    if (teken !== "," || diep) { deel += teken; continue; }
    const genest = /^\s*(?:\w+:)?(\w+)(?:!\w+)?\(([\s\S]*)\)\s*$/.exec(deel);
    const kolom = deel.trim().split(":").at(-1)!.split("->")[0];
    if (genest) controleer(genest[1], genest[2], fouten);
    else if (kolom && kolom !== "*" && kolommen.has(tabel) && !kolommen.get(tabel)!.has(kolom)) fouten.push(`${tabel}.${kolom}`);
    deel = "";
  }
}

describe("databasekolommen", () => {
  it("vraagt en filtert alleen op kolommen die bestaan", () => {
    const fouten: string[] = [];
    for (const naam of readdirSync(map, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(naam) || naam.includes(".test.")) continue;
      const code = readFileSync(join(map, naam), "utf8");
      for (const m of code.matchAll(/\.from\("(\w+)"\)/g)) {
        const keten = code.slice(m.index + m[0].length, m.index + 600).split(/\.from\(|;\n/)[0];
        for (const [, keuze] of keten.matchAll(/\.select\(\s*"([^"]*)"/g)) controleer(m[1], keuze, fouten);
        for (const [, kolom] of keten.matchAll(/\.(?:eq|neq|is|in|gt|gte|lt|lte|order|like|ilike|not|contains)\("(\w+)"/g)) controleer(m[1], kolom, fouten);
      }
    }
    expect(kolommen.size).toBeGreaterThan(20);
    expect(fouten).toEqual([]);
  });
});
