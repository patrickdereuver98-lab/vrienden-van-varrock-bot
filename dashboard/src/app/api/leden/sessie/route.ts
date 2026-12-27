import { controleerSessie } from "@/lib/domein/leden-login";
import { antwoord, vanWebsite } from "@/lib/leden-api";
import { opslag } from "@/lib/leden-login";

// De website vraagt dit bij elke beveiligde pagina en API-aanvraag: {sessie}. POST, zodat de sessie
// nooit in een adres of toegangslog staat.
export const dynamic = "force-dynamic";

export const POST = (request: Request) => vanWebsite(request, "/api/leden/sessie", async (body, inst) => {
  const uit = await controleerSessie(opslag, body.sessie, inst.serverId, Date.now());
  if (uit === "storing") return antwoord({ toegang: false }, 503);
  return uit ? antwoord({ toegang: true, verloopt_op: uit.verlooptOp }) : antwoord({ toegang: false }, 403);
});
