import "server-only";

import * as data from "@/lib/data";
import { actueel, backupCheck, dashboardCheck, geminiCheck, metBotControle, uitvalCheck, type Check } from "@/lib/domein/koppelingen";
import { geleden, toonTijd } from "@/lib/domein/tijd";
import { WIKI } from "@/lib/domein/wiki";
import { botOnline } from "@/lib/status";
import { db } from "@/lib/supabase/admin";

export type { Check, CheckStaat } from "@/lib/domein/koppelingen";

const WOM = "https://api.wiseoldman.net/v2";

/** Leest de WOM-groep live (publieke API, geen sleutel nodig). */
export async function checkWom(groepId: number): Promise<Check> {
  const start = Date.now();
  try {
    const res = await fetch(`${WOM}/groups/${groepId}`, {
      headers: { "User-Agent": "vvv-dashboard" }, signal: AbortSignal.timeout(6000), cache: "no-store",
    });
    if (!res.ok) return { naam: "Wise Old Man", staat: "probleem", detail: `Antwoord ${res.status} voor groep ${groepId}` };
    const groep = (await res.json()) as { name?: string; memberCount?: number };
    return {
      naam: "Wise Old Man", staat: "ok",
      detail: `Groep “${groep.name ?? groepId}” · ${groep.memberCount ?? "?"} leden · ${Date.now() - start} ms`,
    };
  } catch {
    return { naam: "Wise Old Man", staat: "probleem", detail: "Niet bereikbaar (time-out of netwerkfout)" };
  }
}

/** De OSRS Wiki (itemzoeker en droptabellen in de bingo-editor). Klein verzoek, geen itemlijst. */
export async function checkWiki(): Promise<Check> {
  const start = Date.now();
  const naam = "OSRS Wiki";
  try {
    const res = await fetch(`${WIKI}/api.php?action=query&meta=siteinfo&siprop=general&format=json`, {
      headers: { "User-Agent": process.env.WIKI_USER_AGENT?.trim() || "vvv-dashboard/1.0 (OSRS-clanbingo, statuscheck)" },
      signal: AbortSignal.timeout(6000), cache: "no-store",
    });
    return res.ok
      ? { naam, staat: "ok", detail: `Bereikbaar · ${Date.now() - start} ms (items en droptabellen voor de bingo)` }
      : { naam, staat: "probleem", detail: `Antwoord ${res.status}: de itemzoeker in de bingo werkt nu niet.` };
  } catch {
    return { naam, staat: "probleem", detail: "Niet bereikbaar: de itemzoeker in de bingo werkt nu niet." };
  }
}

export async function checkSupabase(): Promise<Check> {
  const start = Date.now();
  const { error } = await db().from("bot_settings").select("key", { head: true, count: "exact" });
  return error
    ? { naam: "Supabase (database)", staat: "probleem", detail: error.message }
    : { naam: "Supabase (database)", staat: "ok", detail: `Bereikbaar · ${Date.now() - start} ms` };
}

/** Rechten die de bot in de Discord-server mist; alleen te zeggen zolang de bot online is. */
export function rechtenCheck(status: { ontbrekende_rechten?: string[] | null } | null, online: boolean): Check {
  const naam = "Discord-rechten";
  if (!status || !online) return { naam, staat: "onbekend", detail: "Onbekend tot de bot online is." };
  const mist = status.ontbrekende_rechten ?? [];
  return mist.length
    ? { naam, staat: "probleem", detail: `De bot mist: ${mist.join(", ")}. Zet dit aan bij Serverinstellingen > Rollen > de rol van de bot.` }
    : { naam, staat: "ok", detail: "De bot heeft de rechten die hij in de server nodig heeft." };
}

/** Laatste geslaagde controle van buiten, per serverproces. Een storing bewaren we niet: die wil je live zien. */
const onlangs = new Map<string, { tot: number; check: Check }>();
const BEWAAR_MS = 5 * 60_000;

async function metGeheugen(sleutel: string, live: boolean, controleer: () => Promise<Check>): Promise<Check> {
  const eerder = onlangs.get(sleutel);
  if (!live && eerder && eerder.tot > Date.now()) return eerder.check;
  const check = await controleer();
  if (check.staat === "ok") onlangs.set(sleutel, { tot: Date.now() + BEWAAR_MS, check });
  else onlangs.delete(sleutel);
  return check;
}

/**
 * Alle koppelingen in één lijst: live gecontroleerd door het dashboard (Supabase, WOM, Wiki)
 * en wat de bot zelf ziet (hartslag, Gemini, storingen). Voor de startpagina en Status.
 * Met `live: false` mogen WOM en de Wiki tot 5 minuten geleden gecontroleerd zijn (het label op Overzicht).
 */
export async function laadChecks(inst: data.Instellingen, status: data.BotStatus | null, live = true): Promise<Check[]> {
  const groep = Number(inst.wom_group_id) || 24359;
  const [supabase, wom, wiki, bot, fouten, uitval] = await Promise.all([
    checkSupabase(), metGeheugen(`wom:${groep}`, live, () => checkWom(groep)), metGeheugen("wiki", live, checkWiki),
    data.koppelingStatus().catch(() => ({} as Record<string, data.KoppelingStatus>))
      .then((rijen) => Object.fromEntries(Object.entries(rijen).map(([k, v]) => [k, actueel(v)]))),
    data.dashboardFouten(24).catch(() => ({ aantal: 0, laatste: null })),
    data.uitvalMelding().catch(() => null),
  ]);
  const online = botOnline(status);
  const sinds = (iso: string) => toonTijd(iso, "kort");
  return [
    {
      naam: "Discord-bot", staat: !status ? "onbekend" : online ? "ok" : "probleem",
      detail: status
        ? `${online ? "Online" : "Offline"} · laatst gezien ${geleden(status.laatst_gezien)}`
          + (status.guild_naam ? ` · server “${status.guild_naam}”` : "")
          + (status.latency_ms != null ? ` · ${status.latency_ms} ms` : "")
          + (status.aantal_commands != null ? ` · ${status.aantal_commands} commands` : "")
        : "Nog nooit gezien: de bot draait nog niet of is nog niet bijgewerkt.",
    },
    rechtenCheck(status, online),
    metBotControle(supabase, bot.supabase, sinds),
    metBotControle(wom, bot.wom, sinds),
    geminiCheck(status?.gemini_actief, !!status, bot.gemini),
    wiki,
    dashboardCheck(fouten.aantal, fouten.laatste?.bericht ?? null, bot.dashboard),
    backupCheck(bot.backup),
    uitvalCheck(uitval),
    {
      naam: "Wise Old Man API-sleutel", staat: !status ? "onbekend" : status.wom_api_key ? "ok" : "optioneel",
      detail: !status ? "Onbekend tot de bot online is."
        : status.wom_api_key ? "Ingesteld (hogere limiet, snellere sync)." : "Niet ingesteld: werkt, maar syncs zijn trager.",
    },
  ];
}
