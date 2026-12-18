import type { NextConfig } from "next";

// Beheerdashboard: elke pagina is persoonlijk (achter inlog) en altijd actueel,
// dus we gebruiken gewone dynamische rendering zonder Cache Components.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Bingokaart-plaatjes worden via een server action geüpload (maximaal 3,5 MB, zie acties-bingo.ts).
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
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
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
