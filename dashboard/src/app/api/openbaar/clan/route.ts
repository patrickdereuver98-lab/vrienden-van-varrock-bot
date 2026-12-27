import { openbaar } from "@/lib/data";
import type { OpenbareGegevens } from "@/lib/domein/openbare-gegevens";
import { meldServerFout } from "@/lib/fout-melden";

// Openbare clangegevens voor vriendenvv.nl: alleen lezen, zonder inlog. Wat eruit gaat staat in
// lib/domein/openbare-gegevens.ts. De site staat op een ander domein, vandaar de CORS-kop.
// Eigen geheugencache van een minuut: een ?x=... in de link slaat het CDN over, maar niet deze. Niet
// `unstable_cache`: dat geeft na een stille periode eerst de oude gegevens en verbergt een kapotte database.
export const dynamic = "force-dynamic";

const CORS = { "Access-Control-Allow-Origin": "*" };
const BEWAAR_MS = 60_000;
let bewaard: { tot: number; gegevens: Promise<OpenbareGegevens> } | null = null;

function haal(): Promise<OpenbareGegevens> {
  if (!bewaard || Date.now() >= bewaard.tot) {
    const nieuw = { tot: Date.now() + BEWAAR_MS, gegevens: openbaar() };
    // Een mislukte poging niet bewaren.
    nieuw.gegevens.catch(() => { if (bewaard === nieuw) bewaard = null; });
    bewaard = nieuw;
  }
  return bewaard.gegevens;
}

export async function GET() {
  try {
    return Response.json(await haal(), {
      headers: { ...CORS, "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=30" },
    });
  } catch (fout) {
    console.error("Openbare gegevens ophalen mislukt:", fout);
    await meldServerFout(fout, "/api/openbaar/clan");
    return Response.json({ fout: "De clangegevens zijn even niet beschikbaar." },
      { status: 503, headers: { ...CORS, "Cache-Control": "no-store" } });
  }
}

/** Voor een browser die eerst vraagt of het mag (bij een extra header in het verzoek). */
export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: { ...CORS, "Access-Control-Allow-Methods": "GET", "Access-Control-Allow-Headers": "*", "Access-Control-Max-Age": "86400" },
  });
}
