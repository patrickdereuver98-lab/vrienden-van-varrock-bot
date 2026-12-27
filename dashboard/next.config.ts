import type { NextConfig } from "next";

// Beheerdashboard: elke pagina is persoonlijk (achter inlog) en altijd actueel,
// dus we gebruiken gewone dynamische rendering zonder Cache Components.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Bingokaart-plaatjes worden via een server action geüpload (maximaal 3,5 MB, zie acties-bingo.ts).
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
    // Een pagina die je net zag (of alvast is opgehaald) staat er bij de volgende klik meteen, hooguit 30
    // seconden oud. Iets opslaan (revalidatePath) of router.refresh() gooit die kopieën direct weg.
    staleTimes: { dynamic: 30, static: 30 },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
