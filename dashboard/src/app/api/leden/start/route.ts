import { NextResponse, type NextRequest } from "next/server";

import { geldigeChallenge, geldigeState, pogingCookie, s256, STATE_MS, toeval } from "@/lib/domein/leden-login";
import { binnenDeRem, ledenInstellingen, ledenLog } from "@/lib/leden-login";
import { POGING_COOKIE, POGING_OPTIES } from "@/lib/leden-cookie";

// Stap 1: de website stuurt de bezoeker hierheen met haar eigen state en PKCE-challenge.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const inst = ledenInstellingen();
  if (!inst) return new Response("De ledenlogin staat nog niet aan.", { status: 503 });
  if (!binnenDeRem(request)) return new Response("Te veel pogingen. Wacht een minuut.", { status: 429 });
  const q = request.nextUrl.searchParams;
  const siteState = q.get("state");
  const siteChallenge = q.get("code_challenge");
  if (!geldigeState(siteState) || !geldigeChallenge(siteChallenge) || q.get("code_challenge_method") !== "S256") {
    await ledenLog("Ledenlogin mislukt: de website stuurde geen geldige state of code_challenge");
    return NextResponse.redirect(`${inst.siteLeden}?melding=mislukt`);
  }
  await ledenLog("Ledenlogin stap 1: door naar Discord", "info");
  const poging = { discordState: toeval(), verifier: toeval(), siteState, siteChallenge };
  const naar = new URL("https://discord.com/oauth2/authorize");
  naar.search = new URLSearchParams({
    response_type: "code", client_id: inst.clientId, scope: "identify", redirect_uri: inst.redirectUri,
    state: poging.discordState, code_challenge: s256(poging.verifier), code_challenge_method: "S256",
    // Wie al eens toestemming gaf, ziet het Discord-scherm niet opnieuw.
    prompt: "none",
  }).toString();
  const antwoord = NextResponse.redirect(naar);
  antwoord.cookies.set(POGING_COOKIE, pogingCookie(poging), { ...POGING_OPTIES, maxAge: STATE_MS / 1000 });
  antwoord.headers.set("Cache-Control", "no-store");
  return antwoord;
}
