import { ledenOverzicht } from "@/lib/data";
import { controleerSessie } from "@/lib/domein/leden-login";
import { voorLid, type Overzicht } from "@/lib/domein/leden-overzicht";
import { antwoord, vanWebsite } from "@/lib/leden-api";
import { opslag } from "@/lib/leden-login";

// Ledengegevens voor de ledenomgeving: {sessie}. Alleen de server van de website (gedeeld geheim) met de
// sessie van een ingelogd clanlid. De sessie wordt bij elk verzoek gecontroleerd; alleen de gegevens zelf
// blijven een minuut in het geheugen.
export const dynamic = "force-dynamic";

let bewaard: { tot: number; gegevens: Promise<Overzicht> } | null = null;

function haal(): Promise<Overzicht> {
  if (!bewaard || Date.now() >= bewaard.tot) {
    const nieuw = { tot: Date.now() + 60_000, gegevens: ledenOverzicht() };
    nieuw.gegevens.catch(() => { if (bewaard === nieuw) bewaard = null; });
    bewaard = nieuw;
  }
  return bewaard.gegevens;
}

export const POST = (request: Request) => vanWebsite(request, "/api/leden/overzicht", async (body, inst) => {
  const sessie = await controleerSessie(opslag, body.sessie, inst.serverId, Date.now());
  if (sessie === "storing") return antwoord({ toegang: false }, 503);
  if (!sessie) return antwoord({ toegang: false }, 403);
  return antwoord({ toegang: true, ...voorLid(await haal(), sessie.discordId) });
});
