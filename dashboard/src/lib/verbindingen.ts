import "server-only";

import { db } from "@/lib/supabase/admin";

/** "optioneel" = werkt zonder, maar met is beter; "onbekend" = nog geen gegevens van de bot. */
export type CheckStaat = "ok" | "probleem" | "optioneel" | "onbekend";
export type Check = { naam: string; staat: CheckStaat; detail: string };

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

export async function checkSupabase(): Promise<Check> {
  const start = Date.now();
  const { error } = await db().from("bot_settings").select("key", { head: true, count: "exact" });
  return error
    ? { naam: "Supabase (database)", staat: "probleem", detail: error.message }
    : { naam: "Supabase (database)", staat: "ok", detail: `Bereikbaar · ${Date.now() - start} ms` };
}
