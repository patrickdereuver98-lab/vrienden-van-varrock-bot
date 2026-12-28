// Login voor de ledenomgeving van vriendenvv.nl, los van het inloggen op het dashboard.
// Website -> /api/leden/start -> Discord -> /api/leden/callback -> website -> /api/leden/token.
// Deny by default: alles wat niet aantoonbaar klopt, is "geen toegang". De database en Discord komen
// als `Opslag` en `Discord` binnen (lib/leden-login.ts), zodat de weigergevallen getest zijn.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const STATE_MS = 10 * 60_000;
export const CODE_MS = 60_000;
/** Toegang wordt bij elk verzoek opnieuw gecontroleerd, dus een vertrokken lid komt er ook eerder uit. */
export const SESSIE_MS = 90 * 24 * 60 * 60_000;
/** Ouder dan dit = de bot loopt niet bij: dan mag niemand erin. */
export const MAX_LIJST_LEEFTIJD_MS = 15 * 60_000;

export type Opslag = {
  stand(): Promise<{ guildId: string; bijgewerktOp: string } | null>;
  magErin(discordId: string): Promise<boolean>;
  /** False als de state al eens gebruikt is. */
  gebruikState(hash: string, verlooptOp: Date): Promise<boolean>;
  bewaarCode(hash: string, discordId: string, challenge: string, verlooptOp: Date): Promise<void>;
  /** Haalt de code weg en geeft hem terug: hij werkt dus maar één keer. */
  neemCode(hash: string): Promise<{ discordId: string; challenge: string; verlooptOp: string } | null>;
  bewaarSessie(hash: string, discordId: string, verlooptOp: Date): Promise<void>;
  sessie(hash: string): Promise<{ discordId: string; verlooptOp: string } | null>;
  wisSessie(hash: string): Promise<void>;
};

export const hash = (waarde: string): string => createHash("sha256").update(waarde).digest("hex");
export const toeval = (): string => randomBytes(32).toString("base64url");
export const s256 = (verifier: string): string => createHash("sha256").update(verifier).digest("base64url");

export function gelijk(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

const STATE = /^[A-Za-z0-9_-]{32,128}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
export const geldigeState = (w: unknown): w is string => typeof w === "string" && STATE.test(w);
export const geldigeChallenge = (w: unknown): w is string => typeof w === "string" && CHALLENGE.test(w);
export const geldigeVerifier = (w: unknown): w is string => typeof w === "string" && VERIFIER.test(w);

/** Wat er tussen start en callback in de cookie van de bezoeker staat. */
export type Poging = { discordState: string; verifier: string; siteState: string; siteChallenge: string };

export function leesPoging(cookie: string | undefined): Poging | null {
  const [discordState, verifier, siteState, siteChallenge, ...rest] = (cookie ?? "").split(" ");
  if (rest.length || !geldigeState(discordState) || !geldigeVerifier(verifier)
    || !geldigeState(siteState) || !geldigeChallenge(siteChallenge)) return null;
  return { discordState, verifier, siteState, siteChallenge };
}
export const pogingCookie = (p: Poging): string => [p.discordState, p.verifier, p.siteState, p.siteChallenge].join(" ");

/** Staat deze persoon op een verse lijst voor de juiste server? */
export async function heeftToegang(opslag: Opslag, discordId: string, serverId: string, nu: number): Promise<"ja" | "nee" | "onbekend"> {
  const stand = await opslag.stand();
  const leeftijd = stand ? nu - Date.parse(stand.bijgewerktOp) : NaN;
  if (!stand || stand.guildId !== serverId || !(leeftijd < MAX_LIJST_LEEFTIJD_MS)) return "onbekend";
  return (await opslag.magErin(discordId)) ? "ja" : "nee";
}

/** Na Discord: eenmalige code voor de website, of een weigering. */
export async function maakCode(opslag: Opslag, p: Poging, discordId: string, serverId: string, nu: number):
  Promise<{ code: string } | { fout: "geweigerd" | "mislukt" | "storing" }> {
  if (!(await opslag.gebruikState(hash(p.discordState), new Date(nu + STATE_MS)))) return { fout: "mislukt" };
  const toegang = await heeftToegang(opslag, discordId, serverId, nu);
  if (toegang !== "ja") return { fout: toegang === "nee" ? "geweigerd" : "storing" };
  const code = toeval();
  await opslag.bewaarCode(hash(code), discordId, p.siteChallenge, new Date(nu + CODE_MS));
  return { code };
}

/** "storing" = we weten het niet (lijst verouderd): weigeren, maar niets weggooien. */
export type Storing = "storing";

/** De server van de website wisselt de code in voor een sessie. */
export async function wisselCode(opslag: Opslag, code: unknown, verifier: unknown, serverId: string, nu: number):
  Promise<{ sessie: string; verlooptOp: string } | Storing | null> {
  if (!geldigeState(code) || !geldigeVerifier(verifier)) return null;
  const rij = await opslag.neemCode(hash(code));
  if (!rij || !(Date.parse(rij.verlooptOp) > nu) || !gelijk(s256(verifier), rij.challenge)) return null;
  const toegang = await heeftToegang(opslag, rij.discordId, serverId, nu);
  if (toegang !== "ja") return toegang === "onbekend" ? "storing" : null;
  const sessie = toeval();
  const verlooptOp = new Date(nu + SESSIE_MS);
  await opslag.bewaarSessie(hash(sessie), rij.discordId, verlooptOp);
  return { sessie, verlooptOp: verlooptOp.toISOString() };
}

/** Bij elke beveiligde pagina en aanvraag. */
export async function controleerSessie(opslag: Opslag, sessie: unknown, serverId: string, nu: number):
  Promise<{ verlooptOp: string; discordId: string } | Storing | null> {
  if (!geldigeState(sessie)) return null;
  const sleutel = hash(sessie);
  const rij = await opslag.sessie(sleutel);
  if (!rij || !(Date.parse(rij.verlooptOp) > nu)) return null;
  const toegang = await heeftToegang(opslag, rij.discordId, serverId, nu);
  if (toegang === "onbekend") return "storing";
  // Rol of lidmaatschap weg: de sessie gaat er ook uit. De bot doet dat ook meteen bij het intrekken.
  if (toegang === "nee") await opslag.wisSessie(sleutel);
  return toegang === "ja" ? { verlooptOp: rij.verlooptOp, discordId: rij.discordId } : null;
}

export async function beeindigSessie(opslag: Opslag, sessie: unknown): Promise<void> {
  if (geldigeState(sessie)) await opslag.wisSessie(hash(sessie));
}

/** Rem per bezoeker (per serverinstantie), zodat niemand Discord via ons kan bestoken. */
export function magNog(recent: Map<string, number[]>, sleutel: string, nu: number, max = 10, venster = 60_000): boolean {
  if (recent.size > 5000) recent.clear();
  const tijden = (recent.get(sleutel) ?? []).filter((t) => nu - t < venster);
  if (tijden.length >= max) return false;
  recent.set(sleutel, [...tijden, nu]);
  return true;
}
