"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { controleerVoorbeeld, isCorrectie } from "@/lib/domein/ai";
import { db } from "@/lib/supabase/admin";

// Extra eventbericht met AI: de bot schrijft eerst een concept, staff past het aan en plaatst het pas daarna.

async function lopendEvent(eventId: string) {
  const { data: ev } = await db().from("events").select("id,type,status").eq("id", eventId).maybeSingle();
  return ev && ["gepland", "actief"].includes(ev.status) ? ev : null;
}

/** Laat de bot met Gemini een concept schrijven. Er gaat nog niets naar Discord. */
export async function vraagConcept(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async (door) => {
    const eventId = tekst(fd, "event_id");
    const wens = tekst(fd, "wens").slice(0, 300);
    if (!eventId || !(await lopendEvent(eventId))) return fout("Dat event is niet (meer) gepland of bezig.");
    // Eén lopend concept per event: een nieuwe vraag vervangt het vorige concept.
    await schrijf(db().from("ai_concepten").update({ status: "weggegooid", bijgewerkt_op: new Date().toISOString() })
      .eq("event_id", eventId).in("status", ["schrijven", "klaar"]));
    const [concept] = await schrijf<{ id: string }[]>(db().from("ai_concepten").insert({
      event_id: eventId, wens: wens || null, aangevraagd_door: door,
    }).select("id"));
    await schrijf(db().from("bot_opdrachten").insert({
      soort: "ai_concept", aangevraagd_door: door, payload: { concept_id: concept.id },
    }));
    return ok("De bot schrijft het concept. Het staat hier binnen een halve minuut; daarna kun je het aanpassen.");
  });
}

/** Plaats de (aangepaste) tekst in #events. Een echte aanpassing wordt een voorbeeld voor de AI. */
export async function plaatsConcept(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async (door) => {
    const id = tekst(fd, "id");
    const nieuweTekst = String(fd.get("tekst") ?? "").trim();
    if (!nieuweTekst) return fout("De tekst is leeg.", "tekst");
    if (nieuweTekst.length > 1900) return fout("Maximaal 1900 tekens.", "tekst");
    const { data: c } = await db().from("ai_concepten").select("id,event_id,status,ai_tekst,wens").eq("id", id).maybeSingle();
    if (!c || c.status !== "klaar") return fout("Dit concept is al geplaatst of weggegooid.");
    const ev = c.event_id ? await lopendEvent(c.event_id) : null;
    if (!ev) return fout("Het event is niet meer gepland of bezig.");
    // Alleen van 'klaar' naar 'plaatsen': zo komt een dubbelklik nooit twee keer in Discord.
    const bijgewerkt = await schrijf<{ id: string }[]>(db().from("ai_concepten").update({
      tekst: nieuweTekst, status: "plaatsen", geplaatst_door: door, fout: null, bijgewerkt_op: new Date().toISOString(),
    }).eq("id", id).eq("status", "klaar").select("id"));
    if (!bijgewerkt.length) return fout("Dit concept is net al geplaatst.");
    await schrijf(db().from("bot_opdrachten").insert({
      soort: "event_bericht", aangevraagd_door: door, payload: { concept_id: id },
    }));
    const geleerd = fd.get("leren") === "ja" && isCorrectie(c.ai_tekst, nieuweTekst);
    if (geleerd) {
      await schrijf(db().from("ai_voorbeelden").insert({
        soort: "aankondiging", event_type: ev.type, situatie: c.wens, tekst: nieuweTekst, bron: "correctie", door,
      }));
    }
    await log("AI-eventbericht goedgekeurd om te plaatsen", door, "info", {
      actie: "ai.concept_plaatsen", details: { aangepast: isCorrectie(c.ai_tekst, nieuweTekst), voorbeeld: geleerd },
    });
    return ok(`De bot plaatst het bericht binnen 30 seconden in #events.${geleerd ? " Je aanpassing is bewaard als voorbeeld voor de AI." : ""}`);
  });
}

export async function gooiConceptWeg(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async () => {
    await schrijf(db().from("ai_concepten").update({ status: "weggegooid", bijgewerkt_op: new Date().toISOString() })
      .eq("id", tekst(fd, "id")).in("status", ["schrijven", "klaar"]));
    return ok("Concept weggegooid.");
  });
}

// ------------------------------------------------------------------ voorbeelden en lessen

/** Voorbeeld of les toevoegen (tabblad AI trainen, of vanuit het nakijken van een screenshot). */
export async function voegVoorbeeldToe(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/teksten", async (door) => {
    const v = { soort: tekst(fd, "soort"), event_type: tekst(fd, "event_type"), tekst: String(fd.get("tekst") ?? "").trim(),
      oordeel: tekst(fd, "oordeel"), situatie: tekst(fd, "situatie").slice(0, 500) };
    const probleem = controleerVoorbeeld(v);
    if (probleem) return fout(probleem, probleem.includes("tekens") || probleem.includes("Schrijf") || probleem.includes("Plak") ? "tekst" : undefined);
    await schrijf(db().from("ai_voorbeelden").insert({
      soort: v.soort, event_type: v.event_type || null, tekst: v.tekst, situatie: v.situatie || null,
      oordeel: v.oordeel === "goed" || v.oordeel === "fout" ? v.oordeel : null, bron: "handmatig", door,
    }));
    await log(`AI-voorbeeld toegevoegd (${v.soort})`, door, "info", { actie: "ai.voorbeeld" });
    return ok("Toegevoegd. De bot gebruikt het binnen 2 minuten.");
  });
}

export async function wijzigVoorbeeld(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/teksten", async (door) => {
    const id = tekst(fd, "id");
    const actie = tekst(fd, "actie");
    if (actie === "verwijder") {
      await schrijf(db().from("ai_voorbeelden").delete().eq("id", id));
      await log("AI-voorbeeld verwijderd", door, "info", { actie: "ai.voorbeeld" });
      return ok("Verwijderd.");
    }
    await schrijf(db().from("ai_voorbeelden").update({ actief: actie === "aan" }).eq("id", id));
    return ok(actie === "aan" ? "Staat weer aan." : "Staat uit; de AI gebruikt het niet meer.");
  });
}
