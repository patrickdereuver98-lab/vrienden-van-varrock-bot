"use server";

import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { BOSSES } from "@/lib/domein/osrs";
import { RAIDS, type WomWaarden } from "@/lib/domein/teamindeling";
import { leesSpeler, type SpelerStats } from "@/lib/domein/speler";
import { db } from "@/lib/supabase/admin";

// Actuele EHB, EHP en boss-KC voor de teamindeling. Per metric één groepsranglijst van
// Wise Old Man (alle leden in één verzoek), een paar uur bewaard in wom_hiscores.

const WOM = "https://api.wiseoldman.net/v2";

const XP30 = "xp_30d";
const MAX_BOSSES = 8; // + ehb, ehp en 6 raids = max. 16 verzoeken; WOM staat zonder API-key ~20 per minuut toe

function headers(): HeadersInit {
  return { "User-Agent": process.env.WOM_USER_AGENT?.trim() || "vvv-dashboard (bingo-teamindeling)" };
}

type Rij = { player?: { id?: number }; data?: { kills?: number; value?: number; experience?: number } };

async function haalRanglijst(groep: number, metric: string): Promise<{ wom_player_id: number; waarde: number }[]> {
  const uit: { wom_player_id: number; waarde: number }[] = [];
  for (let offset = 0; offset < 2000; offset += 500) {
    const url = `${WOM}/groups/${groep}/hiscores?metric=${encodeURIComponent(metric)}&limit=500&offset=${offset}`;
    const res = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (res.status === 429) throw new Error("Wise Old Man vraagt om even te wachten. Probeer het over een minuut opnieuw.");
    if (!res.ok) throw new Error(`Wise Old Man gaf ${res.status} op ${metric}.`);
    const pagina = (await res.json()) as Rij[];
    for (const r of pagina) {
      if (typeof r.player?.id !== "number") continue;
      const w = r.data?.kills ?? r.data?.value ?? 0;
      uit.push({ wom_player_id: r.player.id, waarde: Math.max(0, Number(w) || 0) });
    }
    if (pagina.length < 500) break;
  }
  return uit;
}

/**
 * Haalt ehb, ehp, raids-KC en de KC van de gekozen bosses op (wat ouder is dan 6 uur) en geeft alles terug.
 * Raids gaan altijd mee (voor het niveau); onbekende metrics vallen af; maximaal 8 kaartbosses.
 */
export async function haalWomWaarden(bosses: string[]): Promise<{ waarden: WomWaarden; fout?: string; opgehaald: number }> {
  await vereisBeheerder();
  const kaart = [...new Set(bosses.filter((b) => BOSSES.includes(b) && !(RAIDS as readonly string[]).includes(b)))].slice(0, MAX_BOSSES);
  const metrics = ["ehb", "ehp", ...RAIDS, ...kaart];
  const groep = Number((await data.instellingen()).wom_group_id ?? 0);
  const bekend = await data.womWaarden(metrics);
  let fout: string | undefined;
  let opgehaald = 0;
  for (const metric of metrics) {
    if (bekend.vers.has(metric)) continue;
    if (!groep) { fout = "Er is geen WOM-groep ingesteld (Instellingen)."; break; }
    try {
      const rijen = await haalRanglijst(groep, metric);
      const nu = new Date().toISOString();
      await db().from("wom_hiscores").delete().eq("metric", metric);
      if (rijen.length) await db().from("wom_hiscores").upsert(rijen.map((r) => ({ ...r, metric, opgehaald_op: nu })));
      bekend.waarden[metric] = Object.fromEntries(rijen.map((r) => [String(r.wom_player_id), r.waarde]));
      opgehaald++;
    } catch (e) {
      fout = e instanceof Error ? e.message : "Wise Old Man is nu niet bereikbaar.";
      break; // niet doorgaan: anders lopen we verder tegen de limiet aan
    }
  }
  return { waarden: bekend.waarden, fout, opgehaald };
}


/** XP van de laatste 30 dagen per lid (één WOM-verzoek per 500 leden), voor het filter op Leden. */
export async function haalActiviteit(): Promise<{ fout?: string }> {
  await vereisBeheerder();
  const groep = Number((await data.instellingen()).wom_group_id ?? 0);
  if (!groep) return { fout: "Er is geen WOM-groep ingesteld (Instellingen)." };
  try {
    const rijen: { wom_player_id: number; waarde: number }[] = [];
    for (let offset = 0; offset < 2000; offset += 500) {
      const url = `${WOM}/groups/${groep}/gained?metric=overall&period=month&limit=500&offset=${offset}`;
      const res = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(20_000), cache: "no-store" });
      if (res.status === 429) return { fout: "Wise Old Man vraagt om even te wachten. Probeer het over een minuut opnieuw." };
      if (!res.ok) return { fout: `Wise Old Man gaf ${res.status}.` };
      const pagina = (await res.json()) as { player?: { id?: number }; data?: { gained?: number } }[];
      for (const r of pagina) {
        if (typeof r.player?.id === "number") rijen.push({ wom_player_id: r.player.id, waarde: Math.max(0, Number(r.data?.gained) || 0) });
      }
      if (pagina.length < 500) break;
    }
    if (!rijen.length) return { fout: "Wise Old Man gaf geen leden terug." };
    const nu = new Date().toISOString();
    const { error } = await db().from("wom_hiscores").upsert(rijen.map((r) => ({ ...r, metric: XP30, opgehaald_op: nu })));
    if (error) return { fout: "Opslaan mislukt." };
    await db().from("wom_hiscores").delete().eq("metric", XP30).lt("opgehaald_op", nu); // wie uit de groep is
    return {};
  } catch {
    return { fout: "Wise Old Man is nu niet bereikbaar." };
  }
}

/** Stats van één speler voor de popup: skills, EHP/EHB en top 5 bosses (één WOM-verzoek). */
export async function spelerStats(rsn: string): Promise<{ stats?: SpelerStats; fout?: string }> {
  await vereisBeheerder();
  const naam = rsn.trim().slice(0, 12);
  if (!naam) return { fout: "Geen RSN bekend." };
  try {
    const res = await fetch(`${WOM}/players/${encodeURIComponent(naam)}`, {
      headers: headers(), signal: AbortSignal.timeout(10_000), cache: "no-store",
    });
    if (res.status === 404) return { fout: "Deze speler staat niet op Wise Old Man." };
    if (res.status === 429) return { fout: "Wise Old Man vraagt om even te wachten. Probeer het zo opnieuw." };
    if (!res.ok) return { fout: `Wise Old Man gaf ${res.status}.` };
    const stats = leesSpeler(await res.json());
    return stats ? { stats } : { fout: "Wise Old Man heeft nog geen stats van deze speler." };
  } catch {
    return { fout: "Wise Old Man is nu niet bereikbaar." };
  }
}
