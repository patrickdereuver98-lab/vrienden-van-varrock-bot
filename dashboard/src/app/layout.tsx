import type { Metadata } from "next";
import localFont from "next/font/local";

import "./globals.css";

// Archivo (OFL, zie fonts/OFL.txt). Lokaal, zodat de build geen Google nodig heeft.
const archivo = localFont({
  src: "./fonts/archivo.woff2", variable: "--font-archivo", weight: "100 900", display: "swap",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
});

export const metadata: Metadata = {
  title: { default: "VvV-bot beheer", template: "%s · VvV-bot beheer" },
  description: "Beheerdashboard van de Vrienden van Varrock Discord-bot",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="nl" className={archivo.variable}>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
