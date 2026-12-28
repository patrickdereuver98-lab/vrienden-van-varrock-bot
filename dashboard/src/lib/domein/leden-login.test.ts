import { beforeEach, describe, expect, it } from "vitest";

import {
  controleerSessie, beeindigSessie, gelijk, hash, leesPoging, magNog, maakCode, pogingCookie, s256, toeval,
  wisselCode, type Opslag, type Poging,
} from "./leden-login";

const SERVER = "1074589106308399184";
const LID = "111111111111111111";
const NU = Date.parse("2026-12-27T12:00:00Z");
const MINUUT = 60_000;

function nepOpslag() {
  const s = {
    stand: { guildId: SERVER, bijgewerktOp: new Date(NU - MINUUT).toISOString() } as { guildId: string; bijgewerktOp: string } | null,
    leden: new Set([LID]),
    states: new Set<string>(),
    codes: new Map<string, { discordId: string; challenge: string; verlooptOp: string }>(),
    sessies: new Map<string, { discordId: string; verlooptOp: string }>(),
  };
  const opslag: Opslag = {
    stand: async () => s.stand,
    magErin: async (id) => s.leden.has(id),
    gebruikState: async (h) => (s.states.has(h) ? false : !!s.states.add(h)),
    bewaarCode: async (h, discordId, challenge, t) => void s.codes.set(h, { discordId, challenge, verlooptOp: t.toISOString() }),
    neemCode: async (h) => { const r = s.codes.get(h) ?? null; s.codes.delete(h); return r; },
    bewaarSessie: async (h, discordId, t) => void s.sessies.set(h, { discordId, verlooptOp: t.toISOString() }),
    sessie: async (h) => s.sessies.get(h) ?? null,
    wisSessie: async (h) => void s.sessies.delete(h),
  };
  return { s, opslag };
}

let s: ReturnType<typeof nepOpslag>["s"];
let opslag: Opslag;
let verifier: string;
let poging: Poging;
beforeEach(() => {
  ({ s, opslag } = nepOpslag());
  verifier = toeval();
  poging = { discordState: toeval(), verifier: toeval(), siteState: toeval(), siteChallenge: s256(verifier) };
});

async function code(): Promise<string> {
  const uit = await maakCode(opslag, poging, LID, SERVER, NU);
  if (!("code" in uit)) throw new Error(uit.fout);
  return uit.code;
}
const sessie = async () => ((await wisselCode(opslag, await code(), verifier, SERVER, NU)) as { sessie: string }).sessie;

describe("ledenlogin", () => {
  it("geeft een clanlid een code, een sessie en toegang; alles alleen gehasht", async () => {
    const t = await sessie();
    expect(await controleerSessie(opslag, t, SERVER, NU)).not.toBeNull();
    expect([...s.sessies.keys()]).toEqual([hash(t)]);
    expect(s.codes.size).toBe(0);
  });

  it("weigert wie niet op de lijst staat", async () => {
    s.leden.clear();
    expect(await maakCode(opslag, poging, LID, SERVER, NU)).toEqual({ fout: "geweigerd" });
    expect(s.codes.size).toBe(0);
  });

  it.each([
    ["ontbreekt", null],
    ["verouderd is", { guildId: SERVER, bijgewerktOp: new Date(NU - 16 * MINUUT).toISOString() }],
    ["van een andere server is", { guildId: "999999999999999999", bijgewerktOp: new Date(NU).toISOString() }],
    ["geen geldige tijd heeft", { guildId: SERVER, bijgewerktOp: "onzin" }],
  ])("weigert iedereen als de stand %s", async (_, stand) => {
    const t = await sessie();
    s.stand = stand;
    expect(await controleerSessie(opslag, t, SERVER, NU)).toBe("storing");
    expect(s.sessies.size).toBe(1); // een storing wist geen sessies
    poging.discordState = toeval();
    expect(await maakCode(opslag, poging, LID, SERVER, NU)).toEqual({ fout: "storing" });
  });

  it("gebruikt een state maar één keer", async () => {
    await code();
    expect(await maakCode(opslag, poging, LID, SERVER, NU)).toEqual({ fout: "mislukt" });
  });

  it("wisselt een code maar één keer, op tijd en alleen met de juiste verifier", async () => {
    const eerste = await code();
    expect(await wisselCode(opslag, eerste, verifier, SERVER, NU)).not.toBeNull();
    expect(await wisselCode(opslag, eerste, verifier, SERVER, NU)).toBeNull();
    poging.discordState = toeval();
    const tweede = await code();
    expect(await wisselCode(opslag, tweede, toeval(), SERVER, NU)).toBeNull();
    expect(await wisselCode(opslag, tweede, verifier, SERVER, NU)).toBeNull(); // na een foute poging weg
    poging.discordState = toeval();
    expect(await wisselCode(opslag, await code(), verifier, SERVER, NU + 61_000)).toBeNull();
    expect(await wisselCode(opslag, 5, verifier, SERVER, NU)).toBeNull();
  });

  it("geeft geen sessie als de rol tussen code en inwisselen verdwijnt", async () => {
    const c = await code();
    s.leden.clear();
    expect(await wisselCode(opslag, c, verifier, SERVER, NU)).toBeNull();
  });

  it("wist de sessie als de rol weg is, zodat hij niet herleeft", async () => {
    const t = await sessie();
    s.leden.clear();
    expect(await controleerSessie(opslag, t, SERVER, NU)).toBeNull();
    s.leden.add(LID);
    expect(await controleerSessie(opslag, t, SERVER, NU)).toBeNull();
  });

  it("verloopt na 90 dagen en werkt niet meer na uitloggen", async () => {
    const t = await sessie();
    const later = NU + 90 * 24 * 60 * MINUUT;
    s.stand = { guildId: SERVER, bijgewerktOp: new Date(later).toISOString() };
    expect(await controleerSessie(opslag, t, SERVER, later)).toBeNull(); // verlopen, ook met verse lijst
    s.stand = { guildId: SERVER, bijgewerktOp: new Date(NU).toISOString() };
    await beeindigSessie(opslag, t);
    expect(await controleerSessie(opslag, t, SERVER, NU)).toBeNull();
  });

  it("leest alleen een complete, geldige cookie", () => {
    expect(leesPoging(pogingCookie(poging))).toEqual(poging);
    for (const fout of [undefined, "", "a b c d", `${pogingCookie(poging)} extra`]) expect(leesPoging(fout)).toBeNull();
  });

  it("vergelijkt geheimen en remt herhaalde pogingen", () => {
    expect(gelijk("Bearer a", "Bearer a")).toBe(true);
    expect(gelijk("", "Bearer a")).toBe(false);
    const recent = new Map<string, number[]>();
    for (let i = 0; i < 10; i++) expect(magNog(recent, "ip", NU)).toBe(true);
    expect(magNog(recent, "ip", NU)).toBe(false);
    expect(magNog(recent, "ip", NU + MINUUT)).toBe(true);
  });

  it("gebruikt S256 zoals in RFC 7636", () => {
    expect(s256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});
