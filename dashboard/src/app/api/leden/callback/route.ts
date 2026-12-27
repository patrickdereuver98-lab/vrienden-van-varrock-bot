import { NextResponse, type NextRequest } from "next/server";

import { gelijk, leesPoging, maakCode } from "@/lib/domein/leden-login";
import { meldServerFout } from "@/lib/fout-melden";
import { POGING_COOKIE, POGING_OPTIES } from "@/lib/leden-cookie";
import { discordIdVoorCode, foutcode } from "@/lib/leden-discord";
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

  // Waarom het misging, voor het logboek en de Vercel-logs; nooit codes, state of tokens.
  const mislukt = async (reden: string) => {
    await ledenLog(`Ledenlogin mislukt: ${reden}`);
    return melding("mislukt");
  };

  const q = request.nextUrl.searchParams;
  const code = q.get("code");
  const poging = leesPoging(request.cookies.get(POGING_COOKIE)?.value);
  if (!poging) return mislukt("geen inlogcookie (andere browser of app, of langer dan 10 minuten)");
  if (!gelijk(q.get("state") ?? "", poging.discordState)) return mislukt("state hoort bij een andere poging");
  if (!code || code.length > 200) return mislukt(`Discord gaf geen code (${foutcode(q.get("error"))})`);
  try {
    const wie = await discordIdVoorCode(code, poging.verifier, inst);
    if ("reden" in wie) return mislukt(wie.reden);
    const uit = await maakCode(opslag, poging, wie.id, inst.serverId, Date.now());
    if ("fout" in uit) {
      if (uit.fout === "mislukt") return mislukt("deze inlogpoging was al gebruikt");
      await ledenLog(uit.fout === "storing"
        ? "Ledenlogin geweigerd: de toegangslijst van de bot is verouderd of ontbreekt"
        : "Ledenlogin geweigerd");
      return melding(uit.fout);
    }
    await ledenLog("Ledenlogin stap 2: Discord gelukt, door naar de website", "info");
    const terug = new URL(inst.siteCallback);
    terug.search = new URLSearchParams({ code: uit.code, state: poging.siteState }).toString();
    return naar(terug.toString());
  } catch (fout) {
    console.error("Ledenlogin mislukt:", fout);
    await meldServerFout(fout, "/api/leden/callback");
    return melding("storing");
  }
}
