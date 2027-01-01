// Pure logica voor het statusoverzicht van de koppelingen (startpagina en Status).

/** "optioneel" = werkt zonder, maar met is beter; "onbekend" = nog geen gegevens. */
export type CheckStaat = "ok" | "probleem" | "optioneel" | "onbekend";
export type Check = { naam: string; staat: CheckStaat; detail: string };

/** Wat de bot elke 10 minuten zelf vastlegt in `koppeling_status`. */
export type BotControle = {
  staat: "ok" | "storing" | "onbekend"; detail: string | null; storing_sinds: string | null; laatst_gecontroleerd?: string;
};

/** De bot controleert elke 10 minuten; is de laatste controle ouder, dan geldt hij niet meer. */
export const BOT_CONTROLE_GELDIG_MS = 25 * 60_000;

/** Alleen controles die nog actueel zijn (de bot kan offline zijn). */
export function actueel<T extends BotControle>(c: T | undefined, nu = Date.now()): T | undefined {
  if (!c?.laatst_gecontroleerd) return c;
  return nu - Date.parse(c.laatst_gecontroleerd) <= BOT_CONTROLE_GELDIG_MS ? c : undefined;
}

/**
 * Combineert een live controle van het dashboard met wat de bot ziet. De bot draait ergens anders
 * (Railway): ziet hij een storing, dan telt die ook als het dashboard zelf er wel bij kan.
 */
export function metBotControle(live: Check, bot: BotControle | undefined, sinds: (iso: string) => string): Check {
  if (bot?.staat !== "storing" || live.staat === "probleem") return live;
  const wanneer = bot.storing_sinds ? ` sinds ${sinds(bot.storing_sinds)}` : "";
  return { ...live, staat: "probleem", detail: `De bot meldt een storing${wanneer}: ${bot.detail ?? "geen details"}` };
}

/** Gemini: geen sleutel is prima (vaste teksten); een storing volgens de bot is een probleem. */
export function geminiCheck(geminiActief: boolean | null | undefined, botBekend: boolean, bot: BotControle | undefined): Check {
  const naam = "Gemini (AI-teksten)";
  if (!botBekend) return { naam, staat: "onbekend", detail: "Onbekend tot de bot online is." };
  if (!geminiActief) return { naam, staat: "optioneel", detail: "Geen sleutel: de bot gebruikt de vaste teksten." };
  if (bot?.staat === "storing") return { naam, staat: "probleem", detail: bot.detail ?? "AI-teksten lukken niet; de bot gebruikt de vaste teksten." };
  return { naam, staat: "ok", detail: bot?.staat === "ok" ? "Sleutel ingesteld, laatste aanroepen gelukt." : "Sleutel ingesteld, de bot schrijft teksten met AI." };
}

/** Dashboard: fouten van de laatste 24 uur; een storing volgens de bot weegt zwaarder. */
export function dashboardCheck(aantal: number, laatste: string | null, bot: BotControle | undefined): Check {
  const naam = "Dashboard";
  if (bot?.staat === "storing") return { naam, staat: "probleem", detail: bot.detail ?? `${aantal} fouten` };
  if (!aantal) return { naam, staat: "ok", detail: "Geen fouten in de laatste 24 uur." };
  return { naam, staat: "optioneel", detail: `${aantal} ${aantal === 1 ? "fout" : "fouten"} in de laatste 24 uur${laatste ? `, laatste: ${laatste}` : ""}. Zie het logboek.` };
}

/** Back-up: de bot maakt hem elke nacht en kijkt zelf of de laatste niet te oud is. */
export function backupCheck(bot: BotControle | undefined): Check {
  const naam = "Back-up van de database";
  if (!bot) return { naam, staat: "onbekend", detail: "Onbekend tot de bot online is." };
  if (bot.staat === "storing") return { naam, staat: "probleem", detail: bot.detail ?? "Er is al een tijd geen back-up gemaakt." };
  return { naam, staat: bot.staat === "ok" ? "ok" : "optioneel", detail: bot.detail ?? "Er is nog geen back-up gemaakt." };
}

/** Meldt de database het als de bot zelf wegvalt? `rij` = null zolang de bot het nog niet klaarzette. */
export function uitvalCheck(rij: { fout: string | null } | null): Check {
  const naam = "Melding als de bot wegvalt";
  if (!rij) return { naam, staat: "onbekend", detail: "De bot zet dit klaar zodra hij online is en #bot-logs een kanaal heeft." };
  if (rij.fout) return { naam, staat: "optioneel", detail: `${rij.fout} Zet het aan bij Serverinstellingen > Rollen > de rol van de bot.` };
  return { naam, staat: "ok", detail: "Is de bot langer dan 10 minuten weg, dan staat dat in #bot-logs." };
}

/** Eén woord voor de kop: alles goed, iets mis, of nog onbekend. */
export function totaal(checks: Check[]): "ok" | "probleem" | "let-op" {
  if (checks.some((c) => c.staat === "probleem")) return "probleem";
  if (checks.some((c) => c.staat === "optioneel" || c.staat === "onbekend")) return "let-op";
  return "ok";
}
