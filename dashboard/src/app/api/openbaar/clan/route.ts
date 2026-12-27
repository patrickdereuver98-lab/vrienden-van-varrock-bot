import { unstable_cache } from "next/cache";

import { openbaar } from "@/lib/data";

// Openbare clangegevens voor vriendenvv.nl: alleen lezen, zonder inlog. Wat eruit gaat staat in
// lib/domein/openbare-gegevens.ts. De site staat op een ander domein, vandaar de CORS-kop. De gegevens worden een
// minuut bewaard, ook op de server: een ?x=... in de link slaat het CDN over, maar niet deze cache.
export const dynamic = "force-dynamic";

const CORS = { "Access-Control-Allow-Origin": "*" };
const haal = unstable_cache(openbaar, ["openbaar-clan"], { revalidate: 60 });

export async function GET() {
  try {
    return Response.json(await haal(), {
      headers: { ...CORS, "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" },
    });
  } catch (fout) {
    console.error("Openbare gegevens ophalen mislukt:", fout);
    return Response.json({ fout: "De clangegevens zijn even niet beschikbaar." },
      { status: 503, headers: { ...CORS, "Cache-Control": "no-store" } });
  }
}
