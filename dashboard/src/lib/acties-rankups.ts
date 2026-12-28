"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import * as data from "@/lib/data";
import { teHogeRank, WOM_DOOR } from "@/lib/domein/ranks";
import { ruimNaVerlaging } from "@/lib/rank-verlagen";
import { dagenTussen, vandaagLokaal } from "@/lib/domein/tijd";
import { db } from "@/lib/supabase/admin";

/** Vinkt een of meer rank-ups af (in-game gegeven). De bot zet ✅ onder een dagbericht in Discord
 *  zodra alle rank-ups in dat bericht zijn afgevinkt. Kan vanaf Rank-ups en Overzicht, dus alles verversen. */
export async function vinkRankupsAf(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("*", async (door) => {
    const ids = [...new Set(fd.getAll("ids").map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return fout("Vink eerst minstens één rank-up aan.");
    const rijen = await schrijf<{ id: number }[]>(db().from("announcements_log")
      .update({ afgevinkt_op: new Date().toISOString(), afgevinkt_door: `dashboard:${door}` })
      .in("id", ids).eq("kind", "rank_up").is("afgevinkt_op", null).select("id"));
    if (!rijen?.length) return fout("Deze rank-ups waren al afgevinkt.");
    await schrijf(db().from("bot_opdrachten").insert({
      soort: "rank_vinken", aangevraagd_door: door, payload: { ids: rijen.map((r) => r.id) },
    }));
    const n = rijen.length;
    await log(`${n} rank-up${n === 1 ? "" : "s"} afgevinkt`, door);
    return ok(`${n} rank-up${n === 1 ? "" : "s"} afgevinkt. Staan alle rank-ups van een dagbericht afgevinkt, dan zet de bot binnen een minuut ✅ onder dat bericht in Discord.`);
  });
}

/** Per ongeluk afgevinkt: de rank-up staat weer open. Wat Wise Old Man afvinkte is echt gegeven en blijft staan. */
export async function zetRankupTerug(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("*", async (door) => {
    const id = Number(tekst(fd, "id"));
    if (!Number.isInteger(id) || id <= 0) return fout("Rank-up niet gevonden.");
    const rijen = await schrijf<{ id: number; payload: { naar?: string } | null }[]>(db().from("announcements_log")
      .update({ afgevinkt_op: null, afgevinkt_door: null })
      .eq("id", id).eq("kind", "rank_up").not("afgevinkt_op", "is", null).neq("afgevinkt_door", WOM_DOOR).select("id,payload"));
    if (!rijen?.length) return fout("Deze rank-up staat al open, of Wise Old Man heeft gezien dat hij gegeven is.");
    await schrijf(db().from("bot_opdrachten").insert({
      soort: "rank_vinken", aangevraagd_door: door, payload: { ids: [id], terug: true },
    }));
    await log(`Rank-up naar ${rijen[0].payload?.naar ?? "?"} weer opengezet`, door);
    return ok("Staat weer open. De bot haalt ✅ onder het bericht in Discord weg.");
  });
}

/** Te hoge rank die bewust zo is: vastzetten, dan verdwijnt het lid uit de lijst. */
export async function rankKloptZo(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("*", async (door) => {
    const id = tekst(fd, "id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fout("Lid niet gevonden.");
    // Alleen de rank die staff zag: is hij intussen veranderd, dan niet vastzetten.
    const rijen = await schrijf<{ current_rank: string | null; member_accounts: { rsn: string; is_primary: boolean }[] }[]>(db().from("members")
      .update({ manual_override: true }).eq("id", id).eq("manual_override", false).eq("current_rank", tekst(fd, "rank")).select("current_rank,member_accounts(rsn,is_primary)"));
    if (!rijen?.length) return fout("Deze rank stond al vast of is net gewijzigd. Laad de pagina opnieuw.");
    const rsn = rijen[0].member_accounts.find((a) => a.is_primary)?.rsn ?? rijen[0].member_accounts[0]?.rsn;
    await log(`Rank van ${rsn ?? id} vastgezet op ${rijen[0].current_rank ?? "?"}`, door, "info",
      { actie: "lid.bijwerken", details: { member_id: id, manual_override: { van: false, naar: true } } });
    return ok("Vastgezet. De bot geeft dit lid geen rank-ups meer tot je dat uitzet op de ledenkaart.");
  });
}

/** Staff heeft de rank in-game verlaagd: zet hem hier op de rank die bij de dagen hoort. De bot doet dit nooit zelf. */
export async function rankVerlaagd(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("*", async (door) => {
    const id = tekst(fd, "id");
    const [leden, tiers] = await Promise.all([data.leden(), data.rankTiers()]);
    const lid = leden.find((l) => l.id === id);
    if (!lid) return fout("Lid niet gevonden.");
    // Opnieuw uitrekenen: de rank komt nooit uit het formulier.
    const teHoog = teHogeRank(lid, tiers, vandaagLokaal());
    if (!teHoog?.hoort) return fout("Voor dit lid is er geen lagere rank die past.");
    const rijen = await schrijf<unknown[]>(db().from("members")
      .update({ current_rank: teHoog.hoort, skip_auto_rank_until_eligible: false })
      .eq("id", id).eq("current_rank", lid.current_rank!).select("id"));
    if (!rijen?.length) return fout("Dit lid is net gewijzigd. Laad de pagina opnieuw.");
    await ruimNaVerlaging(id, tiers, teHoog.hoort, dagenTussen(lid.joined_clan_at!.slice(0, 10), vandaagLokaal()));
    await schrijf(db().from("rank_history").insert({
      member_id: id, from_rank: lid.current_rank, to_rank: teHoog.hoort, source: `staff:dashboard:${door}`,
    }));
    await schrijf(db().from("bot_opdrachten").insert({
      soort: "rol_sync", aangevraagd_door: door, payload: { member_id: id, van: lid.current_rank },
    }));
    await log(`Rank van ${lid.rsn ?? id} verlaagd van ${lid.current_rank} naar ${teHoog.hoort}`, door, "info",
      { actie: "lid.bijwerken", details: { member_id: id, current_rank: { van: lid.current_rank, naar: teHoog.hoort } } });
    return ok("Verlaagd. De bot zet de Discord-rol binnen een minuut om.");
  });
}

/** Meerdere te hoge ranks tegelijk: vastzetten of als verlaagd vastleggen. Elke keuze is "lid_id|rank". */
export async function teHogeRanks(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const vast = tekst(fd, "besluit") === "vast";
  const keuzes = [...new Set(fd.getAll("lid").map(String))].map((k) => k.split("|")).filter((d) => d.length === 2).slice(0, 100);
  if (!keuzes.length) return fout("Vink eerst minstens één lid aan.");
  let gelukt = 0;
  const mislukt: string[] = [];
  for (const [id, rank] of keuzes) {
    const een = new FormData();
    een.set("id", id);
    een.set("rank", rank);
    // Dezelfde controles en hetzelfde logboek als per lid.
    const res = await (vast ? rankKloptZo : rankVerlaagd)(null, een);
    if (res?.ok) gelukt++;
    else if (res) mislukt.push(res.bericht);
  }
  const klaar = `${gelukt} ${gelukt === 1 ? "lid" : "leden"} ${vast ? "vastgezet" : "verlaagd"}.`;
  return mislukt.length ? fout(`${klaar} ${mislukt.length} niet gelukt: ${mislukt[0]}`) : ok(klaar);
}
