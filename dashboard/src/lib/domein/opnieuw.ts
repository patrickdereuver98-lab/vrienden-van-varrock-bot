import type { VerzondenBericht } from "@/lib/domein/templates";

/** Na 2 minuten nog niet geplaatst: dan ging er waarschijnlijk iets mis (de actie kijkt of het nog in de wachtrij staat). */
export function opnieuwKan(b: VerzondenBericht, nu = Date.now()): boolean {
  return !b.message_id && b.kanaal !== "discord" && nu - Date.parse(b.created_at) > 2 * 60_000;
}
