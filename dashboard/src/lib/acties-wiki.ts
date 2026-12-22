"use server";

import { vereisBeheerder } from "@/lib/auth";
import {
  MAPPING_URL, WIKI, bestandVoor, icoonUrl, leesDrops, leesMapping, rangschik, wikiPagina, zoekPatroon,
  type Drop,
} from "@/lib/domein/wiki";
import { voegSamen, zoekMetrics, type Onderwerp } from "@/lib/domein/onderwerp";
import { db } from "@/lib/supabase/admin";

// Zoeken in OSRS-items en droptabellen voor de bingo-editor. De wiki wordt zo min mogelijk
// aangesproken: de itemlijst staat in osrs_items (eens per twee weken ververst), een
// droptabel in osrs_droptabellen (een week geldig).

const DAG = 24 * 60 * 60 * 1000;
const ITEMS_GELDIG = 14 * DAG;
const DROPS_GELDIG = 7 * DAG;

/** De wiki vraagt om een herkenbare User-Agent; met WIKI_USER_AGENT kun je er contactinfo in zetten. */
function wikiHeaders(): HeadersInit {
  return { "User-Agent": process.env.WIKI_USER_AGENT?.trim() || "vvv-dashboard/1.0 (OSRS-clanbingo, itemzoeker)" };
}

export type ItemTreffer = { naam: string; icoon: string | null; bron: "ge" | "drop" };
export type DropTreffer = Drop & { icoon: string | null };

async function itemlijstVerouderd(): Promise<boolean> {
  const { data } = await db().from("osrs_items").select("bijgewerkt_op").eq("bron", "ge")
    .order("bijgewerkt_op", { ascending: false }).limit(1).maybeSingle();
  return !data || Date.now() - Date.parse(data.bijgewerkt_op as string) > ITEMS_GELDIG;
}

/** Haalt alle verhandelbare items op (één verzoek, ~4000 items) en zet ze in osrs_items. */
async function vernieuwItems(): Promise<number> {
  const res = await fetch(MAPPING_URL, { headers: wikiHeaders(), signal: AbortSignal.timeout(15_000), cache: "no-store" });
  if (!res.ok) throw new Error(`De wiki gaf ${res.status} op de itemlijst.`);
  const items = leesMapping(await res.json());
  if (items.length < 1000) throw new Error("De itemlijst van de wiki lijkt onvolledig; later opnieuw proberen.");
  const nu = new Date().toISOString();
  for (let i = 0; i < items.length; i += 1000) {
    const { error } = await db().from("osrs_items").upsert(items.slice(i, i + 1000).map((it) => ({ ...it, bijgewerkt_op: nu })));
    if (error) throw new Error("Itemlijst opslaan mislukt.");
  }
  return items.length;
}

/** Zoekt items voor de zoekbalk. Is de lijst leeg of oud, dan wordt die eerst (eenmalig) opgehaald. */
export async function zoekItems(zoek: string): Promise<{ items: ItemTreffer[]; fout?: string }> {
  await vereisBeheerder();
  const patroon = zoekPatroon(zoek);
  if (!patroon) return { items: [] };
  let melding: string | undefined;
  if (await itemlijstVerouderd()) {
    try { await vernieuwItems(); } catch (e) {
      melding = e instanceof Error ? e.message : "De wiki is nu niet bereikbaar.";
    }
  }
  const { data, error } = await db().from("osrs_items").select("naam,icoon,bron").ilike("naam", patroon).limit(200);
  if (error) return { items: [], fout: "Zoeken mislukt." };
  const items = rangschik((data ?? []) as { naam: string; icoon: string | null; bron: "ge" | "drop" }[], zoek, 15)
    .map((r) => ({ naam: r.naam, bron: r.bron, icoon: icoonUrl(r.icoon ?? bestandVoor(r.naam)) }));
  return { items, fout: items.length ? undefined : melding };
}

/** Wikipagina's (minigames, activiteiten, gebieden) op titel. Lukt het niet, dan zoeken we zonder. */
async function zoekPaginas(zoek: string): Promise<Onderwerp[]> {
  const url = new URL(`${WIKI}/api.php`);
  for (const [k, v] of Object.entries({ action: "opensearch", search: zoek, limit: "6", namespace: "0", redirects: "resolve", format: "json" })) {
    url.searchParams.set(k, v);
  }
  try {
    const res = await fetch(url, { headers: wikiHeaders(), signal: AbortSignal.timeout(5_000), next: { revalidate: 86_400 } });
    if (!res.ok) return [];
    const [, titels] = (await res.json()) as [string, string[]];
    return titels.filter((t) => !t.includes("/")).map((naam) => ({ naam: naam.slice(0, 80), soort: "wiki" as const, metric: null, icoon: null }));
  } catch {
    return [];
  }
}

/** De ene zoekbalk voor events, stemmingen en berichten: bosses en skills, wikipagina's en items. */
export async function zoekOnderwerp(zoek: string): Promise<Onderwerp[]> {
  await vereisBeheerder();
  const q = zoek.trim().slice(0, 60);
  if (q.length < 2) return [];
  const [paginas, items] = await Promise.all([zoekPaginas(q), zoekItems(q)]);
  return voegSamen(zoekMetrics(q), paginas,
    items.items.slice(0, 8).map((i) => ({ naam: i.naam, soort: "item" as const, metric: null, icoon: i.icoon })));
}

async function wikitext(pagina: string): Promise<string | null> {
  const url = new URL(`${WIKI}/api.php`);
  for (const [k, v] of Object.entries({ action: "parse", page: pagina, prop: "wikitext", redirects: "1", format: "json", formatversion: "2" })) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url, { headers: wikiHeaders(), signal: AbortSignal.timeout(15_000), cache: "no-store" });
  if (!res.ok) throw new Error(`De wiki gaf ${res.status}.`);
  const json = (await res.json()) as { parse?: { wikitext?: string }; error?: { code?: string } };
  if (json.error?.code === "missingtitle") return null;
  return json.parse?.wikitext ?? null;
}

/**
 * Droptabel van een boss (WOM-naam zoals 'zulrah', of een vrije wikipagina).
 * Staan de drops niet op de hoofdpagina (raids), dan kijken we op /Rewards en /Drops.
 */
export async function droptabel(boss: string): Promise<{ pagina: string; drops: DropTreffer[]; fout?: string }> {
  await vereisBeheerder();
  const pagina = wikiPagina(boss).slice(0, 100);
  if (!pagina) return { pagina, drops: [], fout: "Kies een boss." };

  const { data: cache } = await db().from("osrs_droptabellen").select("drops,opgehaald_op").eq("pagina", pagina).maybeSingle();
  let drops: Drop[] | null = cache && Date.now() - Date.parse(cache.opgehaald_op as string) < DROPS_GELDIG
    ? (cache.drops as Drop[]) : null;

  if (!drops) {
    try {
      for (const kandidaat of [pagina, `${pagina}/Rewards`, `${pagina}/Drops`]) {
        const tekst = await wikitext(kandidaat);
        const gevonden = tekst ? leesDrops(tekst) : [];
        if (gevonden.length) { drops = gevonden; break; }
      }
    } catch {
      if (cache) drops = cache.drops as Drop[]; // liever een oude tabel dan niets
      else return { pagina, drops: [], fout: "De wiki is nu niet bereikbaar. Probeer het zo opnieuw." };
    }
    if (!drops?.length) return { pagina, drops: [], fout: `Geen droptabel gevonden op de wikipagina "${pagina}".` };
    await db().from("osrs_droptabellen").upsert({ pagina, drops, opgehaald_op: new Date().toISOString() });
  }

  // Iconen: uit de itemlijst waar bekend, anders de wiki-conventie. Onbekende drops (pets,
  // niet-verhandelbare uniques) gaan de itemlijst in, zodat de zoekbalk ze ook vindt.
  const namen = drops.map((d) => d.naam);
  const { data: bekend } = await db().from("osrs_items").select("naam,icoon").in("naam", namen);
  const iconen = new Map((bekend ?? []).map((r) => [r.naam as string, r.icoon as string | null]));
  const nieuw = drops.filter((d) => !iconen.has(d.naam))
    .map((d) => ({ naam: d.naam, icoon: bestandVoor(d.naam), bron: "drop", bijgewerkt_op: new Date().toISOString() }));
  if (nieuw.length) await db().from("osrs_items").upsert(nieuw, { onConflict: "naam", ignoreDuplicates: true });
  return { pagina, drops: drops.map((d) => ({ ...d, icoon: icoonUrl(iconen.get(d.naam) ?? bestandVoor(d.naam)) })) };
}
