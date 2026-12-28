/**
 * Uitnodigingslink waarmee je de bot aan een Discord-server toevoegt.
 *
 * De rechten volgen uit wat de bot echt doet (zie `src/cogs`). Voeg je iets toe dat een nieuw recht vraagt,
 * zet het dan ook hier, anders ontbreekt het na een nieuwe uitnodiging.
 */
export const BOT_RECHTEN: { naam: string; /** bitnummer in Discords rechtenveld */ bit: number; waarom: string }[] = [
  { naam: "Kanalen beheren", bit: 4, waarom: "teamkanalen van de bingo maken en opruimen" },
  { naam: "Reacties toevoegen", bit: 6, waarom: "✅/❌/⏳ bij inzendingen en stemmen" },
  { naam: "Kanalen bekijken", bit: 10, waarom: "kanalen lezen waarin hij post" },
  { naam: "Berichten sturen", bit: 11, waarom: "aankondigingen, welkom, events" },
  { naam: "Embed-links", bit: 14, waarom: "berichten met een kaartje" },
  { naam: "Bestanden bijvoegen", bit: 15, waarom: "bingokaart en afbeeldingen" },
  { naam: "Berichtgeschiedenis lezen", bit: 16, waarom: "gemiste screenshots alsnog beoordelen" },
  { naam: "@everyone, @here en alle rollen noemen", bit: 17, waarom: "staffrol taggen bij twijfel (@everyone staat uit in de code)" },
  { naam: "Externe emoji", bit: 18, waarom: "clan-emoji in teksten" },
  { naam: "Verbinden", bit: 20, waarom: "voicekanaal per bingoteam beheren (de bot luistert niet mee)" },
  { naam: "Spreken", bit: 21, waarom: "teamleden spreekrecht geven in hun voicekanaal" },
  { naam: "Bijnaam wijzigen", bit: 26, waarom: "eigen bijnaam uit de instellingen" },
  { naam: "Rollen beheren", bit: 28, waarom: "rank-rollen na een rank-up en rechten op teamkanalen" },
  { naam: "Webhooks beheren", bit: 29, waarom: "in #bot-logs melden dat de bot zelf weg is" },
  { naam: "Evenementen beheren", bit: 33, waarom: "geplande Discord-events maken en bijwerken" },
  { naam: "Berichten sturen in threads", bit: 38, waarom: "antwoorden in threads" },
  { naam: "Berichten vastzetten", bit: 51, waarom: "eventbericht en bingokaart vastpinnen" },
];

export function botRechten(): string {
  return BOT_RECHTEN.reduce((som, r) => som | (BigInt(1) << BigInt(r.bit)), BigInt(0)).toString();
}

/** OAuth2-link met scopes bot + applications.commands; null zonder (geldige) application id. */
export function uitnodigingsLink(applicationId: string | null | undefined, guildId?: string | null): string | null {
  if (!applicationId || !/^\d{17,20}$/.test(applicationId)) return null;
  const params = new URLSearchParams({
    client_id: applicationId,
    permissions: botRechten(),
    scope: "bot applications.commands",
  });
  if (guildId && /^\d{17,20}$/.test(guildId)) params.set("guild_id", guildId);
  return `https://discord.com/oauth2/authorize?${params}`;
}

export type BotServer = { id: string; naam: string };

/** De gekozen server moet er een zijn waar de bot in zit; anders een foutmelding. */
export function controleerServer(keuze: string, servers: BotServer[]): BotServer {
  const server = servers.find((s) => s.id === keuze);
  if (!server) throw new Error("Kies een server uit de lijst. Staat hij er niet bij, voeg de bot dan eerst toe.");
  return server;
}
