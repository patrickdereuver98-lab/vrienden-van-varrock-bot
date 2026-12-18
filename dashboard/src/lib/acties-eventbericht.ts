"use server";

import { beveiligd, fout, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { db } from "@/lib/supabase/admin";

/** Laat de bot met Gemini een extra bericht over een event schrijven en in #events plaatsen. */
export async function eventBerichtMetAi(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async (door) => {
    const eventId = tekst(fd, "event_id");
    const wens = tekst(fd, "wens").slice(0, 300);
    if (!eventId) return fout("Kies een event.");
    const { data: ev } = await db().from("events").select("id,status").eq("id", eventId).maybeSingle();
    if (!ev || !["gepland", "actief"].includes(ev.status)) return fout("Dat event is niet (meer) gepland of bezig.");
    await schrijf(db().from("bot_opdrachten").insert({
      soort: "event_bericht", aangevraagd_door: door, payload: { event_id: eventId, wens: wens || null },
    }));
    return ok("De bot schrijft het bericht en plaatst het binnen 30 seconden in #events.");
  });
}
