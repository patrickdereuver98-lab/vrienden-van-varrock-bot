import "server-only";

import { HOUDER_RANKS, houders, type ClanpotDeel, type ClanpotMutatie } from "@/lib/domein/clanpot";
import { donatieOverzicht, type DonatieRij, type Donaties } from "@/lib/domein/donaties";
import { configUit, type WielInzending, type WielPet, type WielRonde } from "@/lib/domein/wiel";
import { cache } from "react";
import { botOnline } from "./status";

import type { AiVoorbeeld } from "@/lib/domein/ai";
import { ranglijst, type Bingo, type BingoTeam, type BingoVakje, type Inzending, bingoWinnaars } from "@/lib/domein/bingo";
import type { DropInzending } from "@/lib/domein/drop";
import type { LidStats, WomWaarden } from "@/lib/domein/teamindeling";
import type { WielWinst, Winnaar } from "@/lib/domein/leaderboard";
import type { RankTier } from "@/lib/domein/ranks";
import type { DiscordLid, KoppelVoorstel, KoppelVooraf } from "@/lib/domein/koppelen";
import type { Teller } from "@/lib/domein/menu";
import type { StemOptie } from "@/lib/domein/stemevent";
import type { Template, VerzondenBericht } from "@/lib/domein/templates";
import { normaliseerRsn } from "@/lib/domein/osrs";
import { nogIngepland } from "@/lib/domein/inplannen";
import { deelnamePerLid, type DeelnameBron, type LidNamen, type Meegedaan, type OudeNaam } from "@/lib/domein/deelname";
import { bouwOverzicht, wasToenVan, type LidRij, type Overzicht } from "@/lib/domein/leden-overzicht";
import { hoofdRsn, openbareGegevens, type OpenbareGegevens, type OpenBingo, type OpenEvent, type OpenKaart, type OpenLid, type OpenMijlpaal } from "@/lib/domein/openbare-gegevens";
import { allePaginas, PAGINA } from "@/lib/domein/paginas";
import { db } from "@/lib/supabase/admin";

// Alle leesacties van het dashboard. Alleen aanroepen vanuit pagina's die eerst
// vereisBeheerder() doen (de service-role key omzeilt RLS).
//
// `cache` = één keer per verzoek: vragen menu, kop en pagina hetzelfde, dan gaat er één keer iets naar de
// database. Pas zo'n gedeeld resultaat nooit ter plekke aan (kopieer eerst voor sort/reverse). In server
// actions doet `cache` niets, dus na een wijziging lees je altijd de nieuwe stand.

export type Instellingen = Record<string, unknown>;

export type Lid = {
  id: string;
  discord_id: string | null;
  discord_name: string | null;
  status: string;
  current_rank: string | null;
  joined_clan_at: string | null;
  manual_override: boolean;
  /** 'wom' = join-datum geschat (eerste keer gezien in Wise Old Man). */
  source?: string;
  rsn: string | null;
  womId?: number | null;
};

export type EventRij = {
  id: string; type: string; title: string; metric: string; starts_at: string; ends_at: string;
  status: string; bron: string; announce_message_id: string | null; discord_event_id: string | null;
  created_by: string | null; prijzen: unknown; live_stand: unknown; stand_bijgewerkt_op: string | null;
  /** Alleen bij drop-events (type DROP). */
  wachtwoord?: string | null; inlever_kanaal_id?: string | null; regels?: unknown; teksten?: unknown;
  uitslag?: unknown; item_waarden?: Record<string, number> | null;
  doel?: number | null; doel_winnaars?: number | null;
  aankondiging?: string | null;
  locatie?: string | null; meedoen?: boolean | null;
  /** Komt elke week terug (alleen eigen events). */
  herhaal?: boolean | null;
};

export type LogRegel = {
  id: number; niveau: string; bron: string; bericht: string; created_at: string;
  door: string | null; actie: string | null; details: Record<string, unknown> | null;
};

export type Opdracht = {
  id: number; soort: string; status: string; aangevraagd_door: string | null; resultaat: string | null;
  payload?: Record<string, unknown> | null;
  created_at: string; klaar_op: string | null;
  /** Ingepland: de bot pakt de opdracht pas op vanaf dit moment. */
  uitvoeren_vanaf?: string | null;
};

export type BotStatus = {
  laatst_gezien: string; gestart_op: string | null; latency_ms: number | null; guild_naam: string | null;
  ontbrekende_rechten?: string[] | null;
  gemini_actief: boolean | null; wom_api_key: boolean | null; aantal_commands: number | null;
  /** Discord-id's als tekst; leeg tot de bot met deze versie draait. */
  application_id?: string | null; guild_id?: string | null; servers?: { id: string; naam: string }[] | null;
};

/** Gooit bij een databasefout; anders de rijen, getypeerd door de aanroeper. */
function check<T>(res: { data: unknown; error: { message: string } | null }): T {
  if (res.error) throw new Error(`Database: ${res.error.message}`);
  return res.data as T;
}

/** Een tabel die pas na een migratie bestaat, telt als leeg. Elke andere fout is een echte fout, geen "niets". */
function checkOfLeeg<T>(res: { data: unknown; error: { message: string; code?: string } | null }): T[] {
  return GEEN_TABEL.includes(res.error?.code ?? "") ? [] : check<T[] | null>(res) ?? [];
}

type AccountRij = { rsn: string; is_primary: boolean; wom_player_id?: number | null };
function primaireRsn(accounts: AccountRij[] | null | undefined): string | null {
  if (!accounts?.length) return null;
  return (accounts.find((a) => a.is_primary) ?? accounts[0]).rsn;
}

export const instellingen = cache(async (): Promise<Instellingen> => {
  const rijen = check<{ key: string; value: unknown }[]>(await db().from("bot_settings").select("key,value"));
  return Object.fromEntries(rijen.map((r) => [r.key, r.value]));
});

export type OpgeslagenTekst = { key: string; inhoud: string; updated_by: string | null; updated_at: string };

export async function teksten(): Promise<Record<string, OpgeslagenTekst>> {
  const rijen = check<OpgeslagenTekst[]>(await db().from("bot_texts").select("key,inhoud,updated_by,updated_at"));
  return Object.fromEntries(rijen.map((r) => [r.key, r]));
}

export const leden = cache(async (): Promise<Lid[]> => {
  // Vertrokken leden tellen mee, dus deze lijst groeit door tot boven één pagina.
  const rijen = await allePaginas((van, tot) => db().from("members").select(
    "id,discord_id,discord_name,status,current_rank,joined_clan_at,manual_override,source,member_accounts(rsn,is_primary,wom_player_id)",
  ).order("id").range(van, tot).then((r) => check<(Omit<Lid, "rsn"> & { member_accounts: AccountRij[] })[]>(r)));
  return rijen.map(({ member_accounts, ...lid }) => ({
    ...lid, rsn: primaireRsn(member_accounts),
    womId: member_accounts.find((a) => a.is_primary)?.wom_player_id ?? null,
  }));
});

/** nurse → main (member_id's). null zolang de kolom nog niet in de database staat; de rest blijft dan werken. */
export async function mainKoppelingen(): Promise<Map<string, string> | null> {
  const res = await db().from("members").select("id,main_member_id").not("main_member_id", "is", null).order("id").limit(PAGINA);
  if (res.error?.code === "42703") return null; // kolom bestaat pas na de migratie
  const rijen = check<{ id: string; main_member_id: string }[]>(res);
  return new Map(rijen.map((r) => [r.id, r.main_member_id]));
}

/** nieuw lid → maatje (member_id's). */
export async function maatjes(): Promise<Map<string, string>> {
  const rijen = check<{ id: string; maatje_member_id: string }[]>(await db().from("members").select("id,maatje_member_id")
    .not("maatje_member_id", "is", null).order("id").limit(PAGINA));
  return new Map(rijen.map((r) => [r.id, r.maatje_member_id]));
}

const oudeRsns = cache((): Promise<OudeNaam[]> =>
  allePaginas((van, tot) => db().from("rsn_historie").select("member_id,oude_rsn,gewijzigd_op").order("id").range(van, tot)
    .then((r) => check<OudeNaam[]>(r))));

async function deelnameBron(): Promise<DeelnameBron> {
  const [events, aanmeldingen, drops, bingos] = await Promise.all([
    allePaginas((van, tot) => db().from("events").select("id,type,title,status,starts_at,ends_at,final_standings")
      .neq("status", "geannuleerd").order("id").range(van, tot).then((r) => check<DeelnameBron["events"]>(r))),
    allePaginas((van, tot) => db().from("event_deelnemers").select("event_id,discord_id").order("event_id").order("discord_id")
      .range(van, tot).then((r) => check<DeelnameBron["aanmeldingen"]>(r))),
    allePaginas((van, tot) => db().from("event_inzendingen").select("event_id,member_id,discord_id").eq("status", "goedgekeurd")
      .order("id").range(van, tot).then((r) => check<DeelnameBron["drops"]>(r))),
    db().from("bingos").select("titel,gestart_op,geeindigd_op,status,bingo_teams(leden)").in("status", ["actief", "afgelopen"])
      .order("created_at", { ascending: false }).limit(100).then((r) => check<DeelnameBron["bingos"]>(r)),
  ]);
  return { events, aanmeldingen, drops, bingos };
}

/** Per lid de events waar het aan meedeed. */
export async function deelname(): Promise<Map<string, Meegedaan[]>> {
  const [bron, uitslagen, namen, oud] = await Promise.all([
    deelnameBron(), winnaars(),
    allePaginas((van, tot) => db().from("members").select("id,discord_id,status,member_accounts(rsn)").order("id").range(van, tot)
      .then((r) => check<LidNamen[]>(r))),
    oudeRsns(),
  ]);
  return deelnamePerLid(bron, uitslagen, namen, oud);
}

const GEEN_TABEL = ["42P01", "PGRST205"]; // bestaat pas na de migratie
/** Iedereen in de Discord-server (de bot houdt dit bij). null = de tabel bestaat nog niet. */
export const discordLeden = cache(async (): Promise<DiscordLid[] | null> => {
  const rijen: DiscordLid[] = [];
  for (;;) {
    const res = await db().from("discord_leden").select("discord_id,naam,weergavenaam,server_sinds")
      .order("discord_id").range(rijen.length, rijen.length + PAGINA - 1);
    if (GEEN_TABEL.includes(res.error?.code ?? "")) return null;
    const deel = check<DiscordLid[]>(res);
    rijen.push(...deel);
    if (deel.length < PAGINA) return rijen;
  }
});

/** Suggesties van de bot die nog openstaan, beste eerst. */
export async function koppelVoorstellen(): Promise<KoppelVoorstel[]> {
  const res = await db().from("koppel_voorstellen").select("member_id,discord_id,score,reden")
    .is("afgewezen_op", null).order("score", { ascending: false }).limit(PAGINA);
  return GEEN_TABEL.includes(res.error?.code ?? "") ? [] : check<KoppelVoorstel[]>(res);
}

/** Nieuwe leden van de laatste twee weken die nog op een koppeling wachten (hetzelfde als de open berichten in Discord). */
export async function aantalNieuwTeKoppelen(): Promise<number> {
  const sinds = new Date(Date.now() - 14 * 864e5).toISOString();
  const { count, error } = await db().from("koppel_meldingen").select("member_id,members!inner(id)", { count: "exact", head: true })
    .eq("status", "open").gte("created_at", sinds).is("members.discord_id", null).neq("members.status", "verlaten");
  return error ? 0 : count ?? 0;
}

/** RSN's die staff vast invulde bij iemand die nog niet in de clan zit. */
export async function koppelVooraf(): Promise<KoppelVooraf[]> {
  const res = await db().from("koppel_vooraf").select("discord_id,rsn,door,created_at").order("created_at").limit(PAGINA);
  return GEEN_TABEL.includes(res.error?.code ?? "") ? [] : check<KoppelVooraf[]>(res);
}

export type LidKaart = {
  lid: Lid & { discord_id: string | null; niveau_override: string | null; notes: string | null };
  accounts: { rsn: string; is_primary: boolean }[];
  ranks: { from_rank: string | null; to_rank: string; source: string; changed_at: string }[];
  namen: { oude_rsn: string; nieuwe_rsn: string; gewijzigd_op: string }[];
  winsten: { event_id: string; titel: string; type: string; positie: number; prijs: string | null; uitgekeerd: boolean; einde: string }[];
  bingoTeam: { bingo: string; bingo_id: string; team: string } | null;
};

/** Alles over één lid voor de ledenkaart: koppeling, rankgeschiedenis, oude namen, winsten en bingoteam. */
export async function lidKaart(id: string): Promise<LidKaart | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const rij = check<(Omit<Lid, "rsn"> & { niveau_override: string | null; notes: string | null; member_accounts: AccountRij[] }) | null>(
    await db().from("members").select(
      "id,discord_id,discord_name,status,current_rank,joined_clan_at,manual_override,niveau_override,source,notes,member_accounts(rsn,is_primary)",
    ).eq("id", id).maybeSingle());
  if (!rij) return null;
  const { member_accounts: accounts, ...lid } = rij;
  const normen = accounts.map((a) => normaliseerRsn(a.rsn)).filter(Boolean);
  type WinRij = { event_id: string; positie: number; rsn_normalized: string; prijs: string | null; prijs_uitgekeerd: boolean;
    events: { title: string; type: string; ends_at: string } | null };
  const namenRijen = db().from("rsn_historie").select("oude_rsn,nieuwe_rsn,gewijzigd_op").eq("member_id", id)
    .order("gewijzigd_op", { ascending: false }).limit(25).then((r) => checkOfLeeg<LidKaart["namen"][number]>(r));
  const [ranks, namen, winsten, bingo] = await Promise.all([
    db().from("rank_history").select("from_rank,to_rank,source,changed_at").eq("member_id", id)
      .order("changed_at", { ascending: false }).limit(25).then((r) => checkOfLeeg<LidKaart["ranks"][number]>(r)),
    namenRijen,
    // De uitslag bewaart de naam van toen, dus ook onder oude namen zoeken.
    namenRijen.then(async (oud) => {
      const zoek = [...new Set([...normen, ...oud.map((n) => normaliseerRsn(n.oude_rsn))])].filter(Boolean);
      if (!zoek.length) return [];
      const rijen = checkOfLeeg<WinRij>(await db().from("event_winners")
        .select("event_id,positie,rsn_normalized,prijs,prijs_uitgekeerd,events(title,type,ends_at)")
        .in("rsn_normalized", zoek).order("created_at", { ascending: false }).limit(50));
      return rijen.filter((w) => wasToenVan(w.rsn_normalized, w.events?.ends_at ?? "", normen, oud));
    }),
    lid.discord_id
      ? db().from("bingo_teams").select("naam,bingo_id,bingos!inner(titel,status)").eq("bingos.status", "actief")
        .contains("leden", [lid.discord_id]).limit(1).maybeSingle().then((r) => (r.error ? null : r.data))
      : Promise.resolve(null),
  ]);
  const team = bingo as { naam: string; bingo_id: string; bingos: { titel: string } | null } | null;
  return {
    lid: { ...lid, rsn: primaireRsn(accounts) },
    accounts,
    ranks,
    namen,
    winsten: winsten.map((w) => ({
      event_id: w.event_id, titel: w.events?.title ?? "Event", type: w.events?.type ?? "", positie: w.positie,
      prijs: w.prijs, uitgekeerd: w.prijs_uitgekeerd, einde: w.events?.ends_at ?? "",
    })),
    bingoTeam: team ? { bingo: team.bingos?.titel ?? "Bingo", bingo_id: team.bingo_id, team: team.naam } : null,
  };
}

export const rankTiers = cache(async (): Promise<RankTier[]> => {
  return check<RankTier[]>(await db().from("rank_tiers").select("*").order("sort_order"));
});

export async function events(limiet = 100): Promise<EventRij[]> {
  return check<EventRij[]>(await db().from("events").select("*").order("starts_at", { ascending: false }).limit(limiet));
}

/** Alle voorbeelden en lessen voor de AI, nieuwste eerst. */
export async function aiVoorbeelden(): Promise<AiVoorbeeld[]> {
  const { data, error } = await db().from("ai_voorbeelden").select("*").order("created_at", { ascending: false }).limit(1000);
  return error ? [] : (data as AiVoorbeeld[]);
}

export type WeekEventDetail = {
  event: EventRij;
  winnaars: { positie: number; rsn: string; gained: number; prijs: string | null; prijs_uitgekeerd: boolean }[];
  /** Wie op "Ik doe mee" klikte, op volgorde van aanmelden (Discord-namen). */
  deelnemers: string[];
};

/** Eén BOTW, SOTW of los event met de uitslag (als die er is). Drop-events hebben `dropEventDetail`. */
export async function weekEventDetail(id: string): Promise<WeekEventDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [event, { data }, mee] = await Promise.all([
    db().from("events").select("*").eq("id", id).neq("type", "DROP").maybeSingle().then((r) => check<EventRij | null>(r)),
    db().from("event_winners").select("positie,rsn,gained,prijs,prijs_uitgekeerd").eq("event_id", id).order("positie").limit(50),
    db().from("event_deelnemers").select("naam").eq("event_id", id).order("created_at").limit(1000),
  ]);
  if (!event) return null;
  return { event, winnaars: (data ?? []) as WeekEventDetail["winnaars"], deelnemers: ((mee.data ?? []) as { naam: string }[]).map((d) => d.naam) };
}

/** Is dit event een drop-event? null = bestaat niet. */
export async function eventType(id: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await db().from("events").select("type").eq("id", id).maybeSingle();
  return (data as { type: string } | null)?.type ?? null;
}

export async function winnaars(): Promise<Winnaar[]> {
  type Rij = { event_id: string; positie: number; rsn: string; gained: number; prijs: string | null;
    prijs_uitgekeerd: boolean; events: { type: string; title: string; metric: string; ends_at: string } | null };
  const [rijen, bingo] = await Promise.all([
    allePaginas((van, tot) => db().from("event_winners")
      .select("event_id,positie,rsn,gained,prijs,prijs_uitgekeerd,events(type,title,metric,ends_at)")
      .order("event_id").order("positie").order("rsn").range(van, tot).then((r) => check<Rij[]>(r))),
    afgelopenBingos(),
  ]);
  return rijen.flatMap((r) =>
    r.events ? [{
      event_type: r.events.type, event_titel: r.events.title, metric: r.events.metric,
      geeindigd_op: r.events.ends_at, positie: r.positie, rsn: r.rsn, gained: r.gained,
      event_id: r.event_id, prijs: r.prijs, prijs_uitgekeerd: r.prijs_uitgekeerd,
    }] : []).concat(bingo.flatMap(bingoWinnaars));
}

export async function wielWinsten(): Promise<WielWinst[]> {
  type Rij = Omit<WielWinst, "hoofd_rsn"> & { members: { member_accounts: { rsn: string; is_primary: boolean }[] | null } | null };
  const rijen = await allePaginas((van, tot) => db().from("wiel_inzendingen")
    .select("member_id,discord_id,naam,rsn,pet,gewonnen_op,members(member_accounts(rsn,is_primary))")
    .not("gewonnen_op", "is", null).order("gewonnen_op").order("id").range(van, tot)
    .then((r) => check<Rij[]>(r as unknown as Parameters<typeof check>[0])));
  return rijen.map(({ members, ...w }) => ({ ...w, hoofd_rsn: members ? hoofdRsn(members) : null }));
}

/** Bingo's met een vastgelegde eindstand; hun teams tellen mee bij Prijzen. */
const afgelopenBingos = cache(async (): Promise<Bingo[]> => {
  return check<Bingo[]>(await db().from("bingos").select("*").eq("status", "afgelopen").not("uitslag", "is", null)
    .order("created_at", { ascending: false }).limit(50));
});

export type LogFilter = {
  niveau?: string; zoek?: string; sinds?: string | null;
  /** Alleen deze bronnen of personen; leeg = alles. */
  bron?: string[]; wie?: string[];
  /** In- en uitloggen is ruis, dus standaard weg. */
  inloggen?: boolean;
};

/** Eén bladzijde van het logboek, nieuwste eerst. `meer` = er is een volgende bladzijde. */
export async function logboek(filter: LogFilter, bladzijde: number, perBladzijde: number): Promise<{ regels: LogRegel[]; meer: boolean }> {
  let q = db().from("bot_log").select("*").order("created_at", { ascending: false }).order("id", { ascending: false });
  if (filter.niveau) q = q.eq("niveau", filter.niveau);
  if (filter.sinds) q = q.gte("created_at", filter.sinds);
  if (filter.bron) q = q.in("bron", filter.bron);
  if (filter.wie) q = q.in("door", filter.wie);
  if (filter.zoek) q = q.ilike("bericht", `%${filter.zoek.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  if (!filter.inloggen) q = q.not("bericht", "like", "Ingelogd%").not("bericht", "like", "Uitgelogd%");
  const van = (bladzijde - 1) * perBladzijde;
  const rijen = check<LogRegel[]>(await q.range(van, van + perBladzijde));
  return { regels: rijen.slice(0, perBladzijde), meer: rijen.length > perBladzijde };
}

/** Eén logregel, voor een link naar een regel die niet meer op de eerste bladzijde staat. */
export async function logRegel(id: string): Promise<LogRegel | null> {
  if (!/^\d{1,18}$/.test(id)) return null;
  return check<LogRegel | null>(await db().from("bot_log").select("*").eq("id", id).maybeSingle());
}

/**
 * De laatste wijzigingen door mensen, voor Overzicht. Zonder in- en uitloggen, taken van de bot en fouten:
 * die staan wel in het volledige logboek.
 */
export async function laatsteWijzigingen(limiet = 5): Promise<LogRegel[]> {
  return check<LogRegel[]>(await db().from("bot_log").select("*").eq("niveau", "info").not("door", "is", null)
    .or("actie.is.null,and(actie.not.in.(inloggen,uitloggen),actie.not.like.taak.*)")
    .order("created_at", { ascending: false }).limit(limiet));
}

/** Wie en welke bronnen in het logboek voorkomen, voor de filtermenu's. */
export async function logKeuzes(): Promise<{ bronnen: string[]; personen: string[] }> {
  const recent = (kolom: "bron" | "door") => db().from("bot_log").select(kolom).not(kolom, "is", null)
    .order("created_at", { ascending: false }).limit(2000)
    .then((r) => [...new Set(check<Record<string, string>[]>(r).map((x) => x[kolom]).filter(Boolean))]);
  const [bronnen, personen] = await Promise.all([recent("bron"), recent("door")]);
  return { bronnen: bronnen.sort(), personen: personen.sort((a, b) => a.localeCompare(b, "nl")) };
}

export type Naamwijziging = {
  id: number; member_id: string; oude_rsn: string; nieuwe_rsn: string; bron: string; gewijzigd_op: string;
};

/** Naamswijzigingen, nieuwste eerst. Met `dagen` alleen de recente. */
export async function naamwijzigingen(dagen?: number, limiet = 2000): Promise<Naamwijziging[]> {
  let q = db().from("rsn_historie").select("id,member_id,oude_rsn,nieuwe_rsn,bron,gewijzigd_op")
    .order("gewijzigd_op", { ascending: false }).limit(limiet);
  if (dagen) q = q.gte("gewijzigd_op", new Date(Date.now() - dagen * 86_400_000).toISOString());
  return check<Naamwijziging[]>(await q);
}

export type KoppelingStatus = {
  koppeling: string; staat: "ok" | "storing" | "onbekend"; detail: string | null; sinds: string;
  laatst_gecontroleerd: string; storing_sinds: string | null;
};

/** Wat de bot elke 10 minuten zelf controleert (WOM, Supabase, Gemini, dashboard). */
export async function koppelingStatus(): Promise<Record<string, KoppelingStatus>> {
  const rijen = check<KoppelingStatus[]>(await db().from("koppeling_status")
    .select("koppeling,staat,detail,sinds,laatst_gecontroleerd,storing_sinds"));
  return Object.fromEntries(rijen.map((r) => [r.koppeling, r]));
}

/** Staat de melding "de bot is weg" klaar? De webhook zelf is geheim en gaat nooit mee. */
export async function uitvalMelding(): Promise<{ fout: string | null } | null> {
  return check<{ fout: string | null } | null>(await db().from("bot_uitval").select("fout").eq("id", 1).maybeSingle());
}

/** Onverwachte fouten in het dashboard sinds `uren` uur geleden. */
export async function dashboardFouten(uren = 24): Promise<{ aantal: number; laatste: LogRegel | null }> {
  const { data, count, error } = await db().from("bot_log").select("*", { count: "exact" })
    .eq("bron", "dashboard").eq("niveau", "fout")
    .gte("created_at", new Date(Date.now() - uren * 3_600_000).toISOString())
    .order("created_at", { ascending: false }).limit(1);
  if (error) throw new Error(`Database: ${error.message}`);
  return { aantal: count ?? 0, laatste: (data?.[0] as LogRegel | undefined) ?? null };
}

export async function recenteRankups(dagen = 30) {
  const vanaf = new Date(Date.now() - dagen * 86_400_000).toISOString();
  type Rij = { from_rank: string | null; to_rank: string; source: string; changed_at: string;
    members: { member_accounts: AccountRij[] } | null };
  const rijen = check<Rij[]>(await db().from("rank_history")
    .select("from_rank,to_rank,source,changed_at,members(member_accounts(rsn,is_primary))")
    .neq("source", "import").gte("changed_at", vanaf).order("changed_at", { ascending: false }).limit(100));
  return rijen.map((r) => ({
    rsn: primaireRsn(r.members?.member_accounts), van: r.from_rank, naar: r.to_rank,
    door: r.source === "auto" ? "bot" : r.source === "wom" ? "WOM" : "staff", op: r.changed_at,
  }));
}

export async function recenteMeldingen(limiet = 30) {
  return check<{ kind: string; dedupe_key: string; payload: Record<string, unknown> | null; created_at: string }[]>(
    await db().from("announcements_log").select("kind,dedupe_key,payload,created_at")
      .eq("posted", true).order("created_at", { ascending: false }).limit(limiet));
}

export async function syncRuns(limiet = 10) {
  return check<{ id: number; kind: string; status: string; started_at: string; details: Record<string, unknown> }[]>(
    await db().from("sync_runs").select("*").neq("kind", "leden_check").order("started_at", { ascending: false }).limit(limiet));
}

/** Leden die de laatste `dagen` dagen nieuw zijn of een andere rank kregen; daarmee meldt het overzicht alleen nieuwe "te hoog". */
export async function recenteRankWijzigingen(dagen = 7): Promise<Set<string>> {
  const sinds = new Date(Date.now() - dagen * 86_400_000).toISOString();
  const [historie, nieuw] = await Promise.all([
    db().from("rank_history").select("member_id").gte("changed_at", sinds).limit(1000),
    db().from("members").select("id").gte("created_at", sinds).limit(1000),
  ]);
  return new Set([
    ...check<{ member_id: string }[]>(historie).map((r) => r.member_id),
    ...check<{ id: string }[]>(nieuw).map((r) => r.id),
  ]);
}

/** Dagelijkse syncs en ledenchecks (elk uur, alleen bewaard bij nieuws) van de laatste `dagen` dagen, voor
 *  erbij/weg op het overzicht. Ook mislukte syncs: de leden kunnen dan al verwerkt zijn. */
export async function ledenSyncs(dagen = 30) {
  const sinds = new Date(Date.now() - dagen * 86_400_000).toISOString();
  return check<{ started_at: string; details: Record<string, unknown> | null }[]>(
    await db().from("sync_runs").select("started_at,details").in("kind", ["wom_sync", "leden_check"])
      .gte("started_at", sinds).order("started_at", { ascending: false }));
}

export const botStatus = cache(async (): Promise<BotStatus | null> => {
  return check<BotStatus | null>(await db().from("bot_status").select("*").eq("id", 1).maybeSingle());
});

export async function opdrachten(limiet = 15): Promise<Opdracht[]> {
  return check<Opdracht[]>(await db().from("bot_opdrachten").select("*").order("created_at", { ascending: false }).limit(limiet));
}

export type DashboardGebruiker = {
  user_id: string; gebruikersnaam: string; status: "wachtend" | "goedgekeurd" | "geweigerd"; rol: "beheerder" | "admin";
  eigenaar?: boolean; methode: "wachtwoord" | "discord"; discord_id?: string | null; aangevraagd_op: string; beoordeeld_door: string | null; beoordeeld_op: string | null;
};

export async function dashboardGebruikers(): Promise<DashboardGebruiker[]> {
  return check<DashboardGebruiker[]>(
    await db().from("dashboard_gebruikers").select("*").order("aangevraagd_op", { ascending: false }),
  );
}

/** Welke Discord-ID's horen bij een clanlid? Zo ziet een admin wie er echt om toegang vraagt. */
export async function clanledenPerDiscord(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rijen = check<{ discord_id: string; member_accounts: { rsn: string; is_primary: boolean }[] }[]>(
    await db().from("members").select("discord_id,member_accounts(rsn,is_primary)").in("discord_id", ids).neq("status", "verlaten"),
  );
  return new Map(rijen.map((r) => [String(r.discord_id),
    r.member_accounts.find((a) => a.is_primary)?.rsn ?? r.member_accounts[0]?.rsn ?? "clanlid"]));
}

export const aantalWachtendeAanvragen = cache(async (): Promise<number> => {
  const { count } = await db().from("dashboard_gebruikers")
    .select("user_id", { count: "exact", head: true }).eq("status", "wachtend");
  return count ?? 0;
});

export async function templates(): Promise<Template[]> {
  return check<Template[]>(await db().from("bericht_templates").select("id,naam,soort,inhoud,reacties,volgorde")
    .order("volgorde").order("naam"));
}

export async function stemOpties(): Promise<StemOptie[]> {
  return check<StemOptie[]>(await db().from("stem_opties").select("id,groep,naam,emoji,metric,volgorde")
    .order("volgorde").order("naam"));
}

/** Eén instelling uit de lijst die de pagina toch al ophaalt; undefined als de database niet antwoordt. */
async function instelling(key: string): Promise<unknown> {
  return (await instellingen().catch((): Instellingen => ({})))[key];
}

/** Eigen emoji uit de servers van de bot (elke 6 uur bijgewerkt door de bot). */
export async function serverEmojis(): Promise<string[]> {
  const waarde = await instelling("server_emojis");
  return Array.isArray(waarde) ? waarde.filter((e): e is string => typeof e === "string") : [];
}

export type ServerRol = { id: string; naam: string; positie: number };

/** Rollen van de clanserver, hoogste eerst (elke 6 uur bijgewerkt door de bot). */
export async function serverRollen(): Promise<ServerRol[]> {
  const waarde = await instelling("server_rollen");
  if (!Array.isArray(waarde)) return [];
  return waarde.filter((r): r is ServerRol => !!r && typeof r === "object"
    && typeof (r as ServerRol).id === "string" && typeof (r as ServerRol).naam === "string");
}

export type ServerKanaal = { id: string; naam: string; categorie: string; positie: number };

/** Tekstkanalen van de clanserver in Discord-volgorde (bij het opstarten, elke 6 uur of via "Lijst vernieuwen"). */
export async function serverKanalen(): Promise<ServerKanaal[]> {
  const waarde = await instelling("server_kanalen");
  if (!Array.isArray(waarde)) return [];
  return waarde.filter((k): k is ServerKanaal => !!k && typeof k === "object"
    && typeof (k as ServerKanaal).id === "string" && typeof (k as ServerKanaal).naam === "string")
    .map((k) => ({ ...k, categorie: typeof k.categorie === "string" ? k.categorie : "" }));
}

export async function verzondenBerichten(limiet = 25): Promise<VerzondenBericht[]> {
  return check<VerzondenBericht[]>(await db().from("verzonden_berichten").select("*")
    .order("created_at", { ascending: false }).limit(limiet));
}

export type Verzonden = {
  id: number; created_at: string; soort: "kanaal" | "dm"; kanaal_id: string; kanaal_naam: string | null;
  ontvanger_id: string | null; ontvanger_naam: string | null; tekst: string; bewerkt_op: string | null;
};

/** Zelfde termijn als BEWAAR_DAGEN in de bot; staat de bot stil, dan toont het dashboard toch niets ouders. */
const bewaardSinds = () => new Date(Date.now() - 90 * 86_400_000).toISOString();

/** Wat de bot verstuurde, nieuwste eerst. */
export async function verzendlog(soort: Verzonden["soort"], limiet = 1000): Promise<Verzonden[]> {
  return allePaginas((van, tot) => db().from("bot_verzonden").select("*").eq("soort", soort)
    .or(`created_at.gte."${bewaardSinds()}",bewerkt_op.gte."${bewaardSinds()}"`)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).range(van, tot)
    .then((r) => check<Verzonden[]>(r)), limiet);
}

/** RSN per Discord-account, voor de ontvangers van DM's. */
export async function rsnPerDiscord(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rijen = check<{ discord_id: string; member_accounts: AccountRij[] | null }[]>(await db().from("members")
    .select("discord_id,member_accounts(rsn,is_primary)").in("discord_id", ids));
  return new Map(rijen.flatMap((r) => {
    const rsn = primaireRsn(r.member_accounts);
    return rsn ? [[r.discord_id, rsn] as const] : [];
  }));
}

/** DM's die niet aankwamen (DM's dicht, account weg). */
export async function mislukteDms(limiet = 50): Promise<LogRegel[]> {
  return check<LogRegel[]>(await db().from("bot_log").select("*").eq("actie", "dm.mislukt")
    .gte("created_at", bewaardSinds()).order("created_at", { ascending: false }).limit(limiet));
}

export type Ingepland = { opdrachtId: number; vanaf: string; bericht: VerzondenBericht };

/** Berichten en stemmingen die nog op hun moment wachten, eerstvolgende eerst. */
export const ingeplandeBerichten = cache(async (): Promise<Ingepland[]> => {
  const res = await db().from("bot_opdrachten").select("id,status,payload,uitvoeren_vanaf").eq("soort", "bericht_sturen")
    .in("status", ["wachtend", "bezig"]).not("uitvoeren_vanaf", "is", null).order("uitvoeren_vanaf").limit(200);
  if (res.error) return []; // kolom bestaat pas na de migratie
  const rijen = (res.data as { id: number; status: string; payload: { bericht_id?: string } | null; uitvoeren_vanaf: string }[])
    .filter((r) => r.payload?.bericht_id && (r.status === "wachtend" || nogIngepland(r.uitvoeren_vanaf)));
  if (!rijen.length) return [];
  const berichten = check<VerzondenBericht[]>(await db().from("verzonden_berichten").select("*")
    .in("id", rijen.map((r) => r.payload!.bericht_id!)).is("message_id", null));
  const opId = new Map(berichten.map((b) => [b.id, b]));
  return rijen.flatMap((r) => {
    const bericht = opId.get(r.payload!.bericht_id!);
    return bericht ? [{ opdrachtId: r.id, vanaf: r.uitvoeren_vanaf, bericht }] : [];
  });
});

export type RankupMelding = {
  id: number; member_id: string | null; rsn: string | null; van: string | null; naar: string | null; geplaatst: string;
  afgevinkt_op: string | null; afgevinkt_door: string | null;
};

/** Rank-up-berichten in Discord: open (nog in-game te geven) en recent afgevinkt. */
export async function rankupMeldingen(): Promise<{ open: RankupMelding[]; afgevinkt: RankupMelding[] }> {
  type Rij = { id: number; member_id: string | null; payload: Record<string, unknown> | null; created_at: string;
    afgevinkt_op: string | null; afgevinkt_door: string | null; members: { member_accounts: AccountRij[] } | null };
  const rijen = check<Rij[]>(await db().from("announcements_log")
    .select("id,member_id,payload,created_at,afgevinkt_op,afgevinkt_door,members(member_accounts(rsn,is_primary))")
    .eq("kind", "rank_up").eq("posted", true).not("message_id", "is", null).not("dedupe_key", "like", "test:%")
    .order("created_at", { ascending: false }).limit(300));
  const naarMelding = (r: Rij): RankupMelding => ({
    id: r.id, member_id: r.member_id, rsn: primaireRsn(r.members?.member_accounts),
    van: (r.payload?.van as string | undefined) ?? null, naar: (r.payload?.naar as string | undefined) ?? null,
    geplaatst: r.created_at, afgevinkt_op: r.afgevinkt_op, afgevinkt_door: r.afgevinkt_door,
  });
  const alle = rijen.map(naarMelding);
  const grens = Date.now() - 14 * 86_400_000;
  return {
    open: alle.filter((m) => !m.afgevinkt_op).reverse(),
    afgevinkt: alle.filter((m) => m.afgevinkt_op && Date.parse(m.afgevinkt_op) >= grens)
      .sort((a, b) => b.afgevinkt_op!.localeCompare(a.afgevinkt_op!)),
  };
}

// ------------------------------------------------------------------ PvM-bingo
export async function bingos(): Promise<Bingo[]> {
  return check<Bingo[]>(await db().from("bingos").select("*").order("created_at", { ascending: false }).limit(50));
}

export type BingoKort = { id: string; titel: string; teams: number; koploper: string | null; vakjes: number; lijnen: number; totaal: number };

/** De lopende bingo met wie er voorstaat, voor de Events-kaart op Overzicht. Licht: geen screenshots. */
export async function lopendeBingo(): Promise<BingoKort | null> {
  const { data: b, error } = await db().from("bingos").select("*").eq("status", "actief").limit(1).maybeSingle();
  if (error || !b) return null;
  const bingo = b as Bingo;
  const [vakjes, teams, inzendingen] = await Promise.all([
    db().from("bingo_vakjes").select("*").eq("bingo_id", bingo.id).then((r) => check<BingoVakje[]>(r)),
    db().from("bingo_teams").select("*").eq("bingo_id", bingo.id).then((r) => check<BingoTeam[]>(r)),
    goedgekeurdeInzendingen(bingo.id),
  ]);
  const [eerste] = ranglijst(bingo.grootte, teams, vakjes, inzendingen);
  const voor = eerste && (eerste.voortgang.vakjes > 0 || eerste.voortgang.lijnen > 0) ? eerste : null;
  return {
    id: bingo.id, titel: bingo.titel, teams: teams.length, koploper: voor?.team.naam ?? null,
    vakjes: voor?.voortgang.vakjes ?? 0, lijnen: voor?.voortgang.lijnen ?? 0, totaal: bingo.grootte * bingo.grootte,
  };
}

/** Alle goedgekeurde inzendingen van een bingo: daar rekenen stand en kaart mee, dus zonder grens. */
function goedgekeurdeInzendingen(bingoId: string): Promise<Inzending[]> {
  return allePaginas((van, tot) => db().from("bingo_inzendingen")
    .select("id,team_id,vakje_id,status,item,aantal,naam,created_at").eq("bingo_id", bingoId).eq("status", "goedgekeurd")
    .order("created_at").order("id").range(van, tot).then((r) => check<Inzending[]>(r)));
}

export type BingoDetail = {
  bingo: Bingo; vakjes: BingoVakje[]; teams: BingoTeam[];
  /** De nieuwste 500, voor de lijst. */
  inzendingen: Inzending[];
  /** Alle goedgekeurde, voor stand en kaart. */
  goedgekeurd: Inzending[];
  /** inzending-id → tijdelijke link (1 uur) naar de screenshot */
  screenshots: Record<string, string>;
  /** tijdelijke link naar het geüploade kaartplaatje */
  achtergrond: string | null;
};

export async function bingoDetail(id: string): Promise<BingoDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [bingo, vakjes, teams, inzendingen, goedgekeurd] = await Promise.all([
    db().from("bingos").select("*").eq("id", id).maybeSingle().then((r) => check<Bingo | null>(r)),
    db().from("bingo_vakjes").select("*").eq("bingo_id", id).order("positie").then((r) => check<BingoVakje[]>(r)),
    db().from("bingo_teams").select("*").eq("bingo_id", id).order("naam").then((r) => check<BingoTeam[]>(r)),
    db().from("bingo_inzendingen").select("*").eq("bingo_id", id).order("created_at", { ascending: false }).limit(500)
      .then((r) => check<Inzending[]>(r)),
    goedgekeurdeInzendingen(id),
  ]);
  if (!bingo) return null;
  // Eerst de te beoordelen screenshots, dan de nieuwste (zo ver als de lijst Inzendingen toont).
  const paden = [...inzendingen.filter((i) => i.status === "twijfel"), ...inzendingen.filter((i) => i.status !== "twijfel")]
    .filter((i) => i.bestand).slice(0, 200).map((i) => i.bestand!);
  const [links, achtergrond] = await Promise.all([
    paden.length ? db().storage.from("bingo").createSignedUrls(paden, 3600).then((r) => r.data) : null,
    bingo.achtergrond ? screenshotLink(bingo.achtergrond) : null,
  ]);
  const perPad = new Map((links ?? []).flatMap((l) => (l.path && l.signedUrl ? [[l.path, l.signedUrl]] : [])));
  const screenshots: Record<string, string> = {};
  for (const i of inzendingen) if (i.bestand && perPad.has(i.bestand)) screenshots[i.id] = perPad.get(i.bestand)!;
  return { bingo: { ...bingo, drempel: Number(bingo.drempel) }, vakjes, teams, inzendingen, goedgekeurd, screenshots, achtergrond };
}

/** Laatste keer dat de bot voor deze bingo teamkanalen maakte, bijwerkte of verwijderde (ook bij de start). */
export async function laatsteKanalenTaak(bingoId: string): Promise<Pick<Opdracht, "status" | "resultaat" | "created_at"> | null> {
  const { data } = await db().from("bot_opdrachten").select("status,resultaat,created_at")
    .or(`and(soort.eq.bingo_kanalen,payload->>bingo_id.eq.${bingoId}),and(soort.eq.bingo_kaart,payload->>bingo_id.eq.${bingoId},payload->>start.eq.true)`)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data as Pick<Opdracht, "status" | "resultaat" | "created_at"> | null;
}

/** Vanaf welke rol staff meekijkt in de teamkanalen van de bingo; null = de rol General. */
export async function bingoStaffRol(): Promise<string | null> {
  const waarde = await instelling("bingo_staff_vanaf_rol");
  return waarde ? String(waarde) : null;
}

/** Actieve leden met hun stats, voor de teamindeling van de bingo. Leeg als de view nog ontbreekt. */
export async function lidStats(): Promise<LidStats[]> {
  const { data, error } = await db().from("lid_stats").select("*").range(0, 1999);
  return error ? [] : (data as LidStats[]);
}

/** Bewaarde WOM-ranglijsten (wom_hiscores) per metric; `vers` = jonger dan 6 uur. */
export async function womWaarden(metrics: string[]): Promise<{ waarden: WomWaarden; vers: Set<string> }> {
  const waarden: WomWaarden = {};
  const vers = new Set<string>();
  if (!metrics.length) return { waarden, vers };
  type Rij = { wom_player_id: number; waarde: number; opgehaald_op: string };
  const grens = Date.now() - 6 * 60 * 60 * 1000;
  // Alle metrics tegelijk: elke ranglijst (ruim 340 spelers) past in één antwoord van hooguit 1000 rijen.
  const lijsten = await Promise.all([...new Set(metrics)].map(async (metric) => {
    const rijen: Rij[] = [];
    for (let van = 0; van < 5000; van += 1000) {
      const res = await db().from("wom_hiscores").select("wom_player_id,waarde,opgehaald_op")
        .eq("metric", metric).order("wom_player_id").range(van, van + 999);
      if (res.error) return null;
      rijen.push(...(res.data ?? []));
      if ((res.data?.length ?? 0) < 1000) break;
    }
    return { metric, rijen };
  }));
  // Mist er één ranglijst door een fout, dan liever geen waarden dan een scheve vergelijking.
  if (lijsten.some((l) => !l)) return { waarden, vers };
  for (const { metric, rijen } of lijsten.filter((l) => l !== null)) {
    for (const r of rijen) {
      (waarden[metric] ??= {})[String(r.wom_player_id)] = Number(r.waarde);
      if (Date.parse(r.opgehaald_op) >= grens) vers.add(metric);
    }
  }
  return { waarden, vers };
}

/** Itemnamen per opgehaalde droptabel (wikipagina → namen), om de bosses van een kaart te herkennen. */
export async function dropNamen(): Promise<Record<string, string[]>> {
  const { data, error } = await db().from("osrs_droptabellen").select("pagina,drops").range(0, 499);
  if (error) return {};
  return Object.fromEntries((data ?? []).map((r) => [r.pagina as string,
    ((r.drops as { naam: string }[]) ?? []).map((d) => d.naam)]));
}

/** itemnaam (kleine letters) → bestandsnaam van het wiki-icoon, voor de namen die in osrs_items staan. */
export async function itemIconen(namen: string[]): Promise<Map<string, string>> {
  const uniek = [...new Set(namen.filter(Boolean))].slice(0, 300);
  if (!uniek.length) return new Map();
  const { data, error } = await db().from("osrs_items").select("naam,icoon").in("naam", uniek);
  if (error) return new Map(); // tabel nog niet gemigreerd: dan gewoon geen iconen
  return new Map((data ?? []).filter((r) => r.icoon).map((r) => [String(r.naam).toLowerCase(), String(r.icoon)]));
}

// ------------------------------------------------------------------ drop-events (bv. Barrows)
/** Alleen bij deze statussen telt een besluit over een inzending nog (zie beoordeelDrop). */
const OPEN_EVENT = ["gepland", "actief"];
export type EventTemplate = {
  id: string; naam: string; titel: string; teksten: { start?: string; eisen?: string } | null; regels: unknown;
  start_tijd: string | null; eind_tijd: string | null; inlever_kanaal_id: string | null; wachtwoord: string | null;
};

export async function eventTemplates(): Promise<EventTemplate[]> {
  const { data, error } = await db().from("event_templates").select("*").order("naam");
  return error ? [] : (data as EventTemplate[]); // tabel nog niet gemigreerd: geen templates
}

export type DropEventDetail = {
  event: EventRij; inzendingen: DropInzending[];
  /** inzending-id → tijdelijke link (1 uur) naar de screenshot */
  screenshots: Record<string, string>;
};

export async function dropEventDetail(id: string): Promise<DropEventDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [event, inzendingen] = await Promise.all([
    db().from("events").select("*").eq("id", id).eq("type", "DROP").maybeSingle().then((r) => check<EventRij | null>(r)),
    db().from("event_inzendingen").select("*").eq("event_id", id).order("created_at", { ascending: false }).limit(500)
      .then((r) => check<DropInzending[]>(r)),
  ]);
  if (!event) return null;
  // Eerst de na te kijken screenshots, dan de nieuwste.
  const paden = [...inzendingen.filter((i) => i.status === "twijfel"), ...inzendingen.filter((i) => i.status !== "twijfel")]
    .filter((i) => i.bestand).slice(0, 100).map((i) => i.bestand!);
  const screenshots: Record<string, string> = {};
  if (paden.length) {
    const { data: links } = await db().storage.from("bingo").createSignedUrls(paden, 3600);
    const perPad = new Map((links ?? []).flatMap((l) => (l.path && l.signedUrl ? [[l.path, l.signedUrl]] : [])));
    for (const i of inzendingen) if (i.bestand && perPad.has(i.bestand)) screenshots[i.id] = perPad.get(i.bestand)!;
  }
  return { event, inzendingen, screenshots };
}

/** Screenshots van drop-events waar staff naar moet kijken. */
export async function aantalDropTeBeoordelen(): Promise<number> {
  return (await dropTwijfelPerEvent()).reduce((som, d) => som + d.aantal, 0);
}

export async function aantalTeBeoordelen(): Promise<number> {
  return [...(await bingoTwijfelPerBingo()).values()].reduce((som, n) => som + n, 0);
}

/** Drop-screenshots met 🔎, per event (voor "Te doen" met een directe link). */
export const dropTwijfelPerEvent = cache(async (): Promise<{ id: string; titel: string; aantal: number }[]> => {
  const data = checkOfLeeg(await db().from("event_inzendingen").select("event_id,events!inner(title,status)").eq("status", "twijfel")
    .in("events.status", OPEN_EVENT).limit(PAGINA));
  const per = new Map<string, { id: string; titel: string; aantal: number }>();
  for (const r of data as unknown as { event_id: string; events: { title: string; status: string } | null }[]) {
    const huidig = per.get(r.event_id) ?? { id: r.event_id, titel: r.events?.title ?? "Drop-event", aantal: 0 };
    huidig.aantal += 1;
    per.set(r.event_id, huidig);
  }
  return [...per.values()];
});

/** Aantal twijfel-screenshots per bingo, voor de eventlijst. */
export const bingoTwijfelPerBingo = cache(async (): Promise<Map<string, number>> => {
  const { data, error } = await db().from("bingo_inzendingen").select("bingo_id,bingos!inner(status)").eq("status", "twijfel")
    .eq("bingos.status", "actief").limit(1000);
  const per = new Map<string, number>();
  if (error || !data) return per;
  for (const r of data as { bingo_id: string }[]) per.set(r.bingo_id, (per.get(r.bingo_id) ?? 0) + 1);
  return per;
});

/** Eén screenshot waar staff naar moet kijken, uit een bingo of een drop-event. */
export type NakijkItem = {
  id: string; vanId: string; vanTitel: string; naam: string; kort: string; waar: string; twijfel: string | null;
  bestand: string | null; created_at: string;
} & ({ soort: "BINGO"; bingo: Inzending; vakjes: BingoVakje[]; teams: BingoTeam[] } | { soort: "DROP"; drop: DropInzending });

export async function nakijkRij(): Promise<NakijkItem[]> {
  const [bingo, drop] = await Promise.all([
    db().from("bingo_inzendingen").select("*,bingos!inner(titel,status)").eq("status", "twijfel")
      .eq("bingos.status", "actief").order("created_at").limit(200),
    db().from("event_inzendingen").select("*,events!inner(title,status)").eq("status", "twijfel")
      .in("events.status", OPEN_EVENT).order("created_at").limit(200),
  ]);
  const bingoRijen = check(bingo) as unknown as (Inzending & { bingos: { titel: string } | null })[];
  const dropRijen = check(drop) as unknown as (DropInzending & { events: { title: string; status: string } | null })[];
  const ids = [...new Set(bingoRijen.map((i) => i.bingo_id))];
  const [vakjes, teams] = ids.length ? await Promise.all([
    db().from("bingo_vakjes").select("*").in("bingo_id", ids).order("positie").then((r) => check<BingoVakje[]>(r)),
    db().from("bingo_teams").select("*").in("bingo_id", ids).order("naam").then((r) => check<BingoTeam[]>(r)),
  ]) : [[], []];
  return [
    ...bingoRijen.map((i): NakijkItem => {
      const eigenTeams = teams.filter((t) => t.bingo_id === i.bingo_id);
      const eigenVakjes = vakjes.filter((v) => v.bingo_id === i.bingo_id);
      const titel = i.bingos?.titel ?? "Bingo";
      return {
        soort: "BINGO", id: i.id, vanId: i.bingo_id, vanTitel: titel, naam: i.naam ?? "Onbekend",
        kort: i.item ? `${i.item}?` : eigenVakjes.find((v) => v.id === i.vakje_id)?.naam ?? titel,
        waar: [titel, eigenTeams.find((t) => t.id === i.team_id)?.naam].filter(Boolean).join(", "),
        twijfel: [i.reden, i.ai?.uitleg && `AI: “${i.ai.uitleg}” (${Math.round(i.ai.zekerheid * 100)}% zeker)`].filter(Boolean).join(" ") || null,
        bestand: i.bestand, created_at: i.created_at, bingo: i, vakjes: eigenVakjes, teams: eigenTeams,
      };
    }),
    ...dropRijen.map((i): NakijkItem => {
      const items = i.items?.length ? i.items : i.ai?.items ?? [];
      const titel = i.events?.title ?? "Drop-event";
      return {
        soort: "DROP", id: i.id, vanId: i.event_id, vanTitel: titel, naam: i.rsn ?? i.naam ?? "Onbekend",
        kort: items.length === 1 ? items[0].naam : items.length ? `${items.length} items` : titel,
        waar: titel,
        twijfel: [i.reden, i.ai?.uitleg && `AI: “${i.ai.uitleg}” (${Math.round((i.ai.zekerheid ?? 0) * 100)}% zeker)`].filter(Boolean).join(" ") || null,
        bestand: i.bestand, created_at: i.created_at, drop: i,
      };
    }),
  ];
}

/** Tijdelijke link (1 uur) naar een screenshot. */
export async function screenshotLink(pad: string): Promise<string | null> {
  const { data } = await db().storage.from("bingo").createSignedUrl(pad, 3600);
  return data?.signedUrl ?? null;
}

/** De bingo met twijfel-screenshots, als het er precies één is (meestal de lopende). */
export async function bingoMetTwijfel(): Promise<string | null> {
  const ids = [...(await bingoTwijfelPerBingo()).keys()];
  return ids.length === 1 ? ids[0] : null;
}

// ------------------------------------------------------------------ tellers voor "Te doen" en het menu
/** Een telling. Bestaat de tabel nog niet (404), dan is er niets te doen; elke andere fout is een echte fout. */
async function tel(res: PromiseLike<{ count: number | null; status: number; error: { message: string } | null }>): Promise<number> {
  const { count, error, status } = await res;
  if (error && status !== 404) throw new Error(`Database: ${error.message || `tellen mislukt (${status})`}`);
  return count ?? 0;
}

/** Rank-up-berichten in Discord die nog in-game gegeven en afgevinkt moeten worden. */
export const aantalRankupsAfTeVinken = cache((): Promise<number> =>
  tel(db().from("announcements_log").select("id", { count: "exact", head: true })
    .eq("kind", "rank_up").eq("posted", true).not("message_id", "is", null).not("dedupe_key", "like", "test:%")
    .is("afgevinkt_op", null)));

/** Prijzen die zijn toegekend maar nog niet uitgekeerd. */
export const aantalPrijzenOpen = cache(async (): Promise<number> => {
  const [events, bingo] = await Promise.all([
    tel(db().from("event_winners").select("event_id", { count: "exact", head: true })
      .not("prijs", "is", null).eq("prijs_uitgekeerd", false)),
    afgelopenBingos(),
  ]);
  return events + bingo.flatMap(bingoWinnaars).filter((w) => w.prijs && !w.prijs_uitgekeerd).length;
});

/** Alles wat in het menu een teller krijgt, per pagina. */
export async function menuTellers(admin: boolean): Promise<Record<Teller, number>> {
  const [gebruikers, bingo, rankups, prijzen, drops, clanpot] = await Promise.all([
    admin ? aantalWachtendeAanvragen() : Promise.resolve(0),
    aantalTeBeoordelen().catch(() => 0),
    aantalRankupsAfTeVinken(), aantalPrijzenOpen(), aantalDropTeBeoordelen(), clanpotTwijfel(),
  ]);
  return { gebruikers, bingo, rankups, drops, prijzen, clanpot };
}

/** Het laatste nakijkbesluit van deze persoon (afgelopen 10 minuten), om een misklik te herzien. */
export async function laatsteBesluit(door: string): Promise<{ naam: string; goed: boolean; href: string } | null> {
  const sinds = new Date(Date.now() - 10 * 60_000).toISOString();
  const [bingo, drop] = await Promise.all([
    db().from("bingo_inzendingen").select("id,bingo_id,naam,status,beoordeeld_op,bingos!inner(status)").eq("beoordeeld_door", door)
      .eq("bingos.status", "actief")
      .eq("bron", "discord").gte("beoordeeld_op", sinds).order("beoordeeld_op", { ascending: false }).limit(1),
    db().from("event_inzendingen").select("id,event_id,rsn,naam,status,beoordeeld_op,events!inner(status)").eq("beoordeeld_door", door)
      .in("events.status", OPEN_EVENT)
      .gte("beoordeeld_op", sinds).order("beoordeeld_op", { ascending: false }).limit(1),
  ]);
  type Rij = { id: string; bingo_id?: string; event_id?: string; naam?: string | null; rsn?: string | null; status: string; beoordeeld_op: string };
  const rij = [...check<Rij[]>(bingo), ...check<Rij[]>(drop)].sort((a, b) => b.beoordeeld_op.localeCompare(a.beoordeeld_op))[0];
  if (!rij) return null;
  return {
    naam: rij.rsn ?? rij.naam ?? "onbekend", goed: rij.status === "goedgekeurd",
    href: rij.bingo_id ? `/bingo/${rij.bingo_id}?tab=inzendingen&herzie=${rij.id}` : `/events/${rij.event_id}?herzie=${rij.id}`,
  };
}

// ------------------------------------------------------------------ Wheel of Pets

/** Wielwinnaars die hun prijs nog niet hebben, voor "Te doen". */
export async function wielUitkeringen(): Promise<{ id: string; naam: string; pet: string; prijs: string }[]> {
  const rijen = checkOfLeeg<{ id: string; rsn: string | null; naam: string | null; pet: string; prijs: string }>(
    await db().from("wiel_inzendingen").select("id,rsn,naam,pet,prijs")
      .not("gewonnen_op", "is", null).not("prijs", "is", null).eq("prijs_uitgekeerd", false).order("gewonnen_op").limit(10));
  return rijen
    .map((w) => ({ id: w.id, naam: w.rsn || w.naam || "Onbekend", pet: w.pet, prijs: w.prijs }));
}

/** Alles voor de wielpagina: instellingen, wat erop staat, pets en inzendingen (met tijdelijke screenshotlinks). */
export async function wiel() {
  const inst = await instellingen();
  const velden = "id,status,pet,naam,rsn,reden,bestand,ronde_id,prijs,prijs_uitgekeerd,gewonnen_op,created_at";
  const [pets, rondes, twijfel, winsten, taken] = await Promise.all([
    db().from("wiel_pets").select("naam,categorie,actief").order("naam").limit(500).then((r) => check<WielPet[]>(r)),
    db().from("wiel_rondes").select("id,categorie,pet,gestart_op,winnaar_inzending").is("geeindigd_op", null)
      .then((r) => check<WielRonde[]>(r)),
    db().from("wiel_inzendingen").select(velden).eq("status", "twijfel").order("created_at").limit(50)
      .then((r) => check<WielInzending[]>(r)),
    db().from("wiel_inzendingen").select(velden).not("gewonnen_op", "is", null).order("gewonnen_op", { ascending: false })
      .limit(100).then((r) => check<WielInzending[]>(r)),
    db().from("bot_opdrachten").select("*").in("soort", ["wiel_draai", "wiel_zet"]).order("created_at", { ascending: false })
      .limit(4).then((r) => check<Opdracht[]>(r)),
  ]);
  const online = botOnline(await botStatus());
  // Rondes die al voorbij zijn maar waar nog een screenshot van openstaat: die moet staff kunnen kiezen.
  const oudeIds = [...new Set(twijfel.flatMap((i) => (i.ronde_id && !rondes.some((r) => r.id === i.ronde_id) ? [i.ronde_id] : [])))];
  const eerder = oudeIds.length
    ? check<WielRonde[]>(await db().from("wiel_rondes").select("id,categorie,pet,gestart_op,winnaar_inzending").in("id", oudeIds))
    : [];
  const screenshots: Record<string, string> = {};
  await Promise.all(twijfel.filter((i) => i.bestand).map(async (i) => {
    const link = await screenshotLink(i.bestand!);
    if (link) screenshots[i.id] = link;
  }));
  return {
    config: configUit(inst.wiel), kanaal: String(inst.channel_wiel ?? ""), bonus: String(inst.wiel_bonus ?? ""), pets, rondes, eerder, twijfel, winsten, screenshots, taken, online, bezig: taken.some((t) => t.status === "wachtend" || t.status === "bezig"),
  };
}

/** Screenshots uit het spaarpot-kanaal die staff nog moet nakijken. */
export async function clanpotTwijfel(): Promise<number> {
  return tel(db().from("clanpot_mutaties").select("id", { count: "exact", head: true }).eq("status", "twijfel"));
}

/** Actieve Generals en hoger: zij hebben vanzelf een deel in de pot. */
export async function clanpotBeheerders(): Promise<{ rsn: string; discord: string | null }[]> {
  const rijen = check<{ discord_name: string | null; member_accounts: AccountRij[] }[]>(await db().from("members")
    .select("discord_name,member_accounts(rsn,is_primary)").in("current_rank", HOUDER_RANKS).eq("status", "actief").limit(100));
  return rijen.flatMap((l) => {
    const rsn = primaireRsn(l.member_accounts);
    return rsn ? [{ rsn, discord: l.discord_name }] : [];
  });
}

/** Wie een deel van de pot heeft, voor "betaald uit de clanpot" bij Prijzen. */
export async function clanpotHouders() {
  const [beheerders, delen] = await Promise.all([
    clanpotBeheerders(),
    db().from("clanpot_delen").select("houder,bedrag,uitgekeerd").then((r) => check<ClanpotDeel[]>(r)),
  ]);
  return houders(beheerders, delen);
}

/** Alles voor de clanpotpagina: stand, nakijken, geschiedenis (met tijdelijke screenshotlinks) en de bot. */
export async function clanpot() {
  const velden = "id,soort,bedrag,status,wie,houder,reden,door,bestand,gemeld_op,created_at";
  const [beheerders, inst, standRij, delen, twijfel, geschiedenis, taken, status, kanalen] = await Promise.all([
    clanpotBeheerders(),
    instellingen(),
    db().from("clanpot_stand").select("stand").single().then((r) => check<{ stand: number }>(r)),
    db().from("clanpot_delen").select("houder,bedrag,uitgekeerd").then((r) => check<ClanpotDeel[]>(r)),
    db().from("clanpot_mutaties").select(velden).eq("status", "twijfel").order("created_at").limit(20)
      .then((r) => check<ClanpotMutatie[]>(r)),
    db().from("clanpot_mutaties").select(velden).eq("status", "geteld").order("created_at", { ascending: false }).limit(60)
      .then((r) => check<ClanpotMutatie[]>(r)),
    db().from("bot_opdrachten").select("*").eq("soort", "clanpot_bericht").order("created_at", { ascending: false })
      .limit(1).then((r) => check<Opdracht[]>(r)),
    botStatus(),
    serverKanalen(),
  ]);
  const paden = [...twijfel, ...geschiedenis].flatMap((m) => (m.bestand ? [m.bestand] : []));
  const { data: links } = paden.length ? await db().storage.from("bingo").createSignedUrls(paden, 3600) : { data: [] };
  const perPad = new Map((links ?? []).flatMap((l) => (l.path && l.signedUrl ? [[l.path, l.signedUrl]] : [])));
  const screenshots: Record<string, string> = {};
  for (const m of [...twijfel, ...geschiedenis]) if (m.bestand && perPad.has(m.bestand)) screenshots[m.id] = perPad.get(m.bestand)!;
  const kanaal = String(inst.channel_clanpot ?? "");
  const naam = kanalen.find((k) => k.id === kanaal)?.naam;
  const taak = taken[0];
  return {
    stand: Number(standRij.stand), twijfel,
    delen: houders(beheerders, delen),
    onverdeeld: Number(delen.find((d) => !d.houder)?.bedrag ?? 0), geschiedenis, screenshots, kanaal,
    kanaalNaam: inst.test_mode !== false ? "het testkanaal" : naam ? `#${naam}` : "het spaarpot-kanaal",
    // Alleen de nieuwste uitkering die nog niet in Discord gemeld is, en niet ouder dan twee weken.
    teMelden: geschiedenis.find((m) => m.soort === "uitkering" && !m.gemeld_op
      && Date.now() - Date.parse(m.created_at) < 14 * 86_400_000) ?? null,
    online: botOnline(status),
    bezig: taak?.status === "wachtend" || taak?.status === "bezig",
    mislukt: taak?.status === "fout" ? taak.resultaat ?? "onbekende fout" : "",
  };
}

/**
 * Voor vriendenvv.nl, zonder inlog. Geeft nooit rijen door: `openbareGegevens` bouwt elk veld zelf op.
 */
export async function openbaar(): Promise<OpenbareGegevens> {
  const [events, bingos, uitslagen, pot, accounts, leden, oudeNamen, inst, mijlpalen, wielwinsten] = await Promise.all([
    db().from("events").select("id,type,title,metric,status,starts_at,ends_at,prijzen,live_stand,doel,doel_winnaars")
      .in("status", ["gepland", "actief"]).order("starts_at").limit(50).then((r) => check<OpenEvent[]>(r)),
    db().from("bingos").select("id,titel,grootte,gestart_op,eind_op,prijzen").eq("status", "actief")
      .then((r) => check<OpenBingo[]>(r)),
    winnaars(),
    db().from("clanpot_stand").select("stand").single().then((r) => check<{ stand: number }>(r)),
    allePaginas((van, tot) => db().from("member_accounts").select("rsn").order("rsn").range(van, tot)
      .then((r) => check<{ rsn: string }[]>(r))),
    allePaginas((van, tot) => db().from("members").select("id,joined_clan_at,source,current_rank,member_accounts(rsn,is_primary)")
      .neq("status", "verlaten").order("id").range(van, tot).then((r) => check<OpenLid[]>(r))),
    // Na een naamswijziging staat een oude drop-winnaar nog onder zijn vorige RSN.
    allePaginas((van, tot) => db().from("rsn_historie").select("oude_rsn").order("id").range(van, tot)
      .then((r) => check<{ oude_rsn: string }[]>(r))),
    instellingen(),
    // Ruim genoeg voor deze en de vorige maand; `posted` = echt gefeliciteerd, geen oude 99 van vóór de bot.
    allePaginas((van, tot) => db().from("announcements_log").select("kind,member_id,skill:payload->>skill,created_at")
      .in("kind", ["level_99", "max"]).eq("posted", true).gte("created_at", new Date(Date.now() - 63 * 864e5).toISOString())
      .order("id").range(van, tot).then((r) => check<OpenMijlpaal[]>(r))),
    wielWinsten(),
  ]);
  return openbareGegevens({ mijlpalen, events, bingos, winnaars: uitslagen, wiel: wielwinsten, leaderboardVanaf: typeof inst.leaderboard_vanaf === "string" ? inst.leaderboard_vanaf : null, clanpot: pot.stand, rsns: [...accounts.map((a) => a.rsn), ...oudeNamen.map((n) => n.oude_rsn)], leden,
    testmodus: inst.test_mode !== false,
    kaart: bingos[0] ? await openKaart(bingos[0].id) : null });
}

/** Voor de ledenomgeving (/api/leden/overzicht), dus alleen achter een ledensessie. */
export async function ledenOverzicht(): Promise<Overzicht> {
  const [leden, tiers, uitslagen, oudeNamen, bron] = await Promise.all([
    allePaginas((van, tot) => db().from("members")
      .select("id,discord_id,status,current_rank,joined_clan_at,manual_override,source,member_accounts(rsn,is_primary)")
      .order("id").range(van, tot).then((r) => check<LidRij[]>(r))),
    db().from("rank_tiers").select("name,sort_order,min_days,is_auto,is_endpoint,discord_role_id")
      .then((r) => check<RankTier[]>(r)),
    winnaars(),
    oudeRsns(),
    deelnameBron(),
  ]);
  return bouwOverzicht({ leden, tiers, winnaars: uitslagen, oudeNamen, deelname: deelnamePerLid(bron, uitslagen, leden, oudeNamen) });
}

/** Voor /api/leden/clanpot, dus alleen achter een ledensessie. De laatste vijftig getelde donaties. */
export async function clanpotDonaties(): Promise<Donaties> {
  const [pot, rijen] = await Promise.all([
    db().from("clanpot_stand").select("stand").single().then((r) => check<{ stand: number }>(r)),
    db().from("clanpot_mutaties").select("wie,bedrag,created_at").eq("soort", "donatie").eq("status", "geteld")
      .order("created_at", { ascending: false }).limit(50).then((r) => check<DonatieRij[]>(r)),
  ]);
  return donatieOverzicht(pot.stand, rijen);
}

async function openKaart(bingoId: string): Promise<OpenKaart> {
  const [vakjes, teams, inzendingen] = await Promise.all([
    db().from("bingo_vakjes").select("id,positie,naam,aliassen,eis").eq("bingo_id", bingoId)
      .then((r) => check<OpenKaart["vakjes"]>(r)),
    db().from("bingo_teams").select("id,naam").eq("bingo_id", bingoId).then((r) => check<OpenKaart["teams"]>(r)),
    allePaginas((van, tot) => db().from("bingo_inzendingen").select("team_id,vakje_id,status,item,aantal,created_at")
      .eq("bingo_id", bingoId).eq("status", "goedgekeurd").order("created_at").order("id").range(van, tot)
      .then((r) => check<OpenKaart["inzendingen"]>(r))),
  ]);
  return { vakjes, teams, inzendingen };
}
