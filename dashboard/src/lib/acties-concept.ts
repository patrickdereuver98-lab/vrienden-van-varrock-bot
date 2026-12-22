"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { db } from "@/lib/supabase/admin";

const PAD = "/berichten";

/** Een bericht dat niet in Discord kwam (bot uit, geen kanaal) nog een keer in de wachtrij zetten. */
export async function verstuurOpnieuw(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const id = tekst(fd, "id");
    const { data } = await db().from("verzonden_berichten").select("titel,message_id").eq("id", id).maybeSingle();
    if (!data) return fout("Bericht niet gevonden.");
    if (data.message_id) return fout("Dit bericht staat al in Discord.");
    const { count, error } = await db().from("bot_opdrachten").select("id", { count: "exact", head: true })
      .eq("soort", "bericht_sturen").in("status", ["wachtend", "bezig"]).contains("payload", { bericht_id: id });
    if (error) throw error;
    if (count) return fout("Dit bericht staat nog in de wachtrij. Kijk bij Bot > Status of de bot aan staat.");
    await schrijf(db().from("bot_opdrachten").insert({ soort: "bericht_sturen", aangevraagd_door: door, payload: { bericht_id: id } }));
    await log(`Bericht opnieuw klaargezet: ${data.titel}`, door);
    return ok("Onderweg naar Discord.");
  });
}
