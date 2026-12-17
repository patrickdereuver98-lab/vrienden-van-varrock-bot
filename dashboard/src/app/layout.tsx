import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: "VvV-bot beheer", template: "%s · VvV-bot beheer" },
  description: "Beheerdashboard van de Vrienden van Varrock Discord-bot",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="nl">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
