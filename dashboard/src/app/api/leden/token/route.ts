import { wisselCode } from "@/lib/domein/leden-login";
import { antwoord, vanWebsite } from "@/lib/leden-api";
import { ledenLog, opslag } from "@/lib/leden-login";

// Stap 3: de server van de website wisselt {code, code_verifier} in voor een sessie.
export const dynamic = "force-dynamic";

export const POST = (request: Request) => vanWebsite(request, "/api/leden/token", async (body, inst) => {
  const uit = await wisselCode(opslag, body.code, body.code_verifier, inst.serverId, Date.now());
  if (uit === "storing") return antwoord({ toegang: false }, 503);
  await ledenLog(uit ? "Ledenlogin stap 3: ingelogd op de website" : "Ledenlogin mislukt: de website bood een ongeldige of verlopen code aan",
    uit ? "info" : "waarschuwing");
  return uit ? antwoord({ toegang: true, sessie: uit.sessie, verloopt_op: uit.verlooptOp }) : antwoord({ toegang: false }, 403);
});
