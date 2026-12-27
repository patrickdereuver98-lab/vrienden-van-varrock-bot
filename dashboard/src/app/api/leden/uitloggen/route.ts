import { beeindigSessie } from "@/lib/domein/leden-login";
import { antwoord, vanWebsite } from "@/lib/leden-api";
import { opslag } from "@/lib/leden-login";

export const dynamic = "force-dynamic";

export const POST = (request: Request) => vanWebsite(request, "/api/leden/uitloggen", async (body) => {
  await beeindigSessie(opslag, body.sessie);
  return antwoord({ toegang: false });
});
