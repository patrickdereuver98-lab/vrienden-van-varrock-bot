import "server-only";

import { gelijk } from "@/lib/domein/leden-login";
import { meldServerFout } from "@/lib/fout-melden";
import { ledenInstellingen, ledenLog, type LedenInstellingen } from "@/lib/leden-login";

const KOPPEN = { "Cache-Control": "no-store" };
export const antwoord = (body: object, status = 200) => Response.json(body, { status, headers: KOPPEN });

/**
 * Voor de routes die alleen de server van de website mag aanroepen (nooit een browser, dus geen CORS):
 * gedeeld geheim, JSON erin, en bij elke fout "geen toegang".
 */
export async function vanWebsite(request: Request, pad: string,
  doe: (body: Record<string, unknown>, inst: LedenInstellingen) => Promise<Response>): Promise<Response> {
  const inst = ledenInstellingen();
  if (!inst) return antwoord({ toegang: false }, 503);
  if (!gelijk(request.headers.get("authorization") ?? "", `Bearer ${inst.siteGeheim}`)) {
    await ledenLog("Ledenlogin mislukt: de website gebruikt een ander LEDEN_SITE_GEHEIM");
    return antwoord({ toegang: false }, 401);
  }
  try {
    const tekst = await request.text();
    if (tekst.length > 2000) return antwoord({ toegang: false }, 400);
    let body: unknown;
    try { body = JSON.parse(tekst); } catch { return antwoord({ toegang: false }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return antwoord({ toegang: false }, 400);
    return await doe(body as Record<string, unknown>, inst);
  } catch (fout) {
    console.error("Ledenlogin mislukt:", fout);
    await meldServerFout(fout, pad);
    return antwoord({ toegang: false }, 503);
  }
}
