import { NextResponse, type NextRequest } from "next/server";

import { gelijk, leesPoging, maakCode } from "@/lib/domein/leden-login";
import { meldServerFout } from "@/lib/fout-melden";
import { POGING_COOKIE, POGING_OPTIES } from "@/lib/leden-cookie";
import { discordIdVoorCode } from "@/lib/leden-discord";
import { binnenDeRem, ledenInstellingen, ledenLog, opslag } from "@/lib/leden-login";

// Stap 2: terug van Discord. Bij toegang gaat de bezoeker met een eenmalige code naar de website.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const inst = ledenInstellingen();
  if (!inst) return new Response("De ledenlogin staat nog niet aan.", { status: 503 });
  if (!binnenDeRem(request)) return new Response("Te veel pogingen. Wacht een minuut.", { status: 429 });
  const naar = (url: string) => {
    const antwoord = NextResponse.redirect(url);
    antwoord.cookies.set(POGING_COOKIE, "", { ...POGING_OPTIES, maxAge: 0 });
    antwoord.headers.set("Cache-Control", "no-store");
    return antwoord;
  };
  const melding = (soort: string) => naar(`${inst.siteLeden}?melding=${soort}`);

  const q = request.nextUrl.searchParams;
  const code = q.get("code");
  const poging = leesPoging(request.cookies.get(POGING_COOKIE)?.value);
  if (!poging || !code || code.length > 200 || !gelijk(q.get("state") ?? "", poging.discordState)) return melding("mislukt");
  try {
    const discordId = await discordIdVoorCode(code, poging.verifier, inst);
    if (!discordId) return melding("mislukt");
    const uit = await maakCode(opslag, poging, discordId, inst.serverId, Date.now());
    if ("fout" in uit) {
      await ledenLog(uit.fout === "storing"
        ? "Ledenlogin geweigerd: de toegangslijst van de bot is verouderd of ontbreekt"
        : "Ledenlogin geweigerd");
      return melding(uit.fout);
    }
    const terug = new URL(inst.siteCallback);
    terug.search = new URLSearchParams({ code: uit.code, state: poging.siteState }).toString();
    return naar(terug.toString());
  } catch (fout) {
    console.error("Ledenlogin mislukt:", fout);
    await meldServerFout(fout, "/api/leden/callback");
    return melding("storing");
  }
}
