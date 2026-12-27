import { openbaar } from "@/lib/data";

// Openbare clangegevens voor vriendenvv.nl: alleen lezen, zonder inlog. Wat eruit gaat staat in
// lib/domein/openbare-gegevens.ts. De site staat op een ander domein, vandaar de CORS-kop; het CDN van Vercel
// bewaart het antwoord een minuut, zodat bezoekers de database niet belasten.
export const dynamic = "force-dynamic";

const CORS = { "Access-Control-Allow-Origin": "*" };

export async function GET() {
  try {
    return Response.json(await openbaar(), {
      headers: { ...CORS, "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" },
    });
  } catch (fout) {
    console.error("Openbare gegevens ophalen mislukt:", fout);
    return Response.json({ fout: "De clangegevens zijn even niet beschikbaar." },
      { status: 503, headers: { ...CORS, "Cache-Control": "no-store" } });
  }
}
