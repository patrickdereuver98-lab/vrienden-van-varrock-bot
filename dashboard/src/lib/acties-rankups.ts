"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import * as data from "@/lib/data";
import { teHogeRank } from "@/lib/domein/ranks";
import { vandaagLokaal } from "@/lib/domein/tijd";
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

/** Te hoge rank die bewust zo is: vastzetten, dan verdwijnt het lid uit de lijst. */
export async function rankKloptZo(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("*", async (door) => {
    const id = tekst(fd, "id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fout("Lid niet gevonden.");
    // Alleen de rank die staff zag: is hij intussen veranderd, dan niet vastzetten.
    const rijen = await schrijf<{ rsn: string | null; current_rank: string | null }[]>(db().from("members")
      .update({ manual_override: true }).eq("id", id).eq("manual_override", false).eq("current_rank", tekst(fd, "rank")).select("rsn,current_rank"));
    if (!rijen?.length) return fout("Deze rank stond al vast of is net gewijzigd. Laad de pagina opnieuw.");
    await log(`Rank van ${rijen[0].rsn ?? id} vastgezet op ${rijen[0].current_rank ?? "?"}`, door, "info",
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
    // De bot meldt elke rank-up maar één keer. Haal de meldingen boven de nieuwe rank weg, anders krijgt
    // dit lid die ranks later nooit meer (en blijft een open rank-up in de lijst staan).
    const nieuw = tiers.find((t) => t.name === teHoog.hoort)!;
    const hoger = tiers.filter((t) => t.sort_order > nieuw.sort_order).map((t) => `rank_up:${id}:${t.name}`);
    if (hoger.length) await schrijf(db().from("announcements_log").delete().in("dedupe_key", hoger));
    // Nooit een felicitatie-DM om een verlaging, ook niet via een eerder afgevinkte rank-up naar deze rank.
    await schrijf(db().from("announcements_log").upsert(
      { kind: "dm", dedupe_key: `dm:rank:${id}:${teHoog.hoort}`, member_id: id, posted: false },
      { onConflict: "dedupe_key", ignoreDuplicates: true },
    ));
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
