import { clanpotDonaties } from "@/lib/data";
import { controleerSessie } from "@/lib/domein/leden-login";
import { antwoord, vanWebsite } from "@/lib/leden-api";
import { opslag } from "@/lib/leden-login";

// Donaties aan de clanpot: {sessie}. Alleen de server van de website (gedeeld geheim) met de sessie van een
// ingelogd clanlid. Zonder cache, zodat een nieuwe donatie er meteen in staat.
export const dynamic = "force-dynamic";

export const POST = (request: Request) => vanWebsite(request, "/api/leden/clanpot", async (body, inst) => {
  const sessie = await controleerSessie(opslag, body.sessie, inst.serverId, Date.now());
  if (sessie === "storing") return antwoord({ toegang: false }, 503);
  if (!sessie) return antwoord({ toegang: false }, 403);
  return antwoord({ toegang: true, ...await clanpotDonaties() });
});
