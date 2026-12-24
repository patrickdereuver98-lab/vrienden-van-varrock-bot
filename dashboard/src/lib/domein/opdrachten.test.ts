import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { OPDRACHT_LABEL } from "./opdrachten";

describe("OPDRACHT_LABEL", () => {
  it("heeft precies de soorten uit db/schema.sql", () => {
    const schema = readFileSync(fileURLToPath(new URL("../../../../db/schema.sql", import.meta.url)), "utf8");
    // De laatste check wint: die vervangt de eerdere.
    const lijst = [...schema.matchAll(/add constraint bot_opdrachten_soort_check\s+check \(soort in \(([^)]*)\)\)/g)].at(-1)![1];
    const soorten = [...lijst.matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(Object.keys(OPDRACHT_LABEL).sort()).toEqual(soorten.sort());
  });
});
