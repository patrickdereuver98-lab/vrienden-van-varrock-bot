import type { BotStatus } from "@/lib/data";

/** De bot schrijft elke 30 seconden een hartslag; na 3 minuten stilte geldt hij als offline. */
export const OFFLINE_NA_MS = 3 * 60_000;

export function botOnline(status: BotStatus | null, nu: Date = new Date()): boolean {
  return !!status && nu.getTime() - new Date(status.laatst_gezien).getTime() < OFFLINE_NA_MS;
}

/** Loopt de WOM-sync achter? (meer dan twee keer het ingestelde interval geleden, of nooit gedaan) */
export function syncAchter(laatste: string | null, intervalMinuten: number, nu: Date = new Date()): boolean {
  return !laatste || nu.getTime() - new Date(laatste).getTime() > 2 * intervalMinuten * 60_000;
}
