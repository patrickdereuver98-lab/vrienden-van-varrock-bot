"use server";

import { beveiligd, fout, log, ok, schrijf, type ActieResultaat } from "@/lib/actie-hulp";
import { db } from "@/lib/supabase/admin";

/** Vinkt een of meer rank-ups af (in-game gegeven); de bot zet daarna ✅ onder de Discord-berichten. */
export async function vinkRankupsAf(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/rankups", async (door) => {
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
    return ok(`${n} rank-up${n === 1 ? "" : "s"} afgevinkt. De bot zet binnen een minuut ✅ onder de berichten in Discord.`);
  });
}
