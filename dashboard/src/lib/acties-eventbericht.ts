"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { vereisEigenaar } from "@/lib/auth";
import { controleerVoorbeeld, isCorrectie, isHerkenning } from "@/lib/domein/ai";
import { berichtSleutel, leesImport, MAX_IMPORT } from "@/lib/domein/ai-import";
import { metEmoji, metEmojis } from "@/lib/emoji-tekst";
import { db } from "@/lib/supabase/admin";

// Extra eventbericht met AI: de bot schrijft eerst een concept, staff past het aan en plaatst het pas daarna.

/** Een concept dat zo lang op schrijven/plaatsen staat, hangt (bot herstart of storing): mag weg. */
const HANGT_NA_MS = 5 * 60_000;

/** Weggooien mag bij schrijven/klaar, en bij plaatsen als het al 5 minuten hangt. */
async function gooiWeg(filter: { id?: string; eventId?: string }) {
  const nu = new Date();
  const oud = new Date(nu.getTime() - HANGT_NA_MS).toISOString();
  let q = db().from("ai_concepten").update({ status: "weggegooid", bijgewerkt_op: nu.toISOString() })
    .or(`status.in.(schrijven,klaar),and(status.eq.plaatsen,bijgewerkt_op.lt.${oud})`);
  if (filter.id) q = q.eq("id", filter.id);
  if (filter.eventId) q = q.eq("event_id", filter.eventId);
  await schrijf(q);
}

async function lopendEvent(eventId: string) {
  const { data: ev } = await db().from("events").select("id,type,status").eq("id", eventId).maybeSingle();
  return ev && ["gepland", "actief"].includes(ev.status) ? ev : null;
}

/** Laat de bot met Gemini een concept schrijven. Er gaat nog niets naar Discord. */
export async function vraagConcept(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async (door) => {
    const eventId = tekst(fd, "event_id");
    const wens = tekst(fd, "wens").slice(0, 300);
    const ev = eventId ? await lopendEvent(eventId) : null;
    if (!ev) return fout("Dat event is niet (meer) gepland of bezig.");
    if (ev.type === "DROP") return fout("Een drop-event heeft zijn eigen berichten.");
    // Eén lopend concept per event (unieke index): een nieuwe vraag vervangt het vorige concept.
    await gooiWeg({ eventId });
    const { data: nieuw, error } = await db().from("ai_concepten").insert({
      event_id: eventId, wens: wens || null, aangevraagd_door: door,
    }).select("id");
    if (error?.code === "23505") return fout("Er wordt al een bericht voor dit event geschreven of geplaatst. Wacht even.");
    if (error || !nieuw?.length) throw new Error(`Opslaan mislukt: ${error?.message ?? "geen rij"}`);
    const concept = nieuw[0] as { id: string };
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
    const nieuweTekst = await metEmoji(String(fd.get("tekst") ?? "").trim());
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
    let geleerd = fd.get("leren") === "ja" && isCorrectie(c.ai_tekst, nieuweTekst);
    if (geleerd) {
      // Het bericht staat al klaar om te plaatsen: een mislukt voorbeeld mag dat niet als fout tonen.
      const { error } = await db().from("ai_voorbeelden").insert({
        soort: "aankondiging", event_type: ev.type, situatie: c.wens, tekst: nieuweTekst, bron: "correctie", door,
      });
      if (error) { console.error("AI-voorbeeld niet opgeslagen:", error.message); geleerd = false; }
    }
    await log("AI-eventbericht goedgekeurd om te plaatsen", door, "info", {
      actie: "ai.concept_plaatsen", details: { aangepast: isCorrectie(c.ai_tekst, nieuweTekst), voorbeeld: geleerd },
    });
    return ok(`De bot plaatst het bericht binnen 30 seconden in #events.${geleerd ? " Je aanpassing is bewaard als voorbeeld voor de AI." : ""}`);
  });
}

export async function gooiConceptWeg(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async () => {
    const id = tekst(fd, "id");
    if (!id) return fout("Concept niet gevonden.");
    await gooiWeg({ id });
    return ok("Concept weggegooid.");
  });
}

// ------------------------------------------------------------------ voorbeelden en lessen

/** Voorbeeld of les toevoegen (Bot > AI > AI trainen). Alleen de eigenaar, net als de rest van de AI-pagina. */
export async function voegVoorbeeldToe(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/ai", async (door) => {
    const v = { soort: tekst(fd, "soort"), event_type: tekst(fd, "event_type"), tekst: await metEmoji(String(fd.get("tekst") ?? "").trim()),
      oordeel: tekst(fd, "oordeel"), situatie: tekst(fd, "situatie").slice(0, 500) };
    const probleem = controleerVoorbeeld(v);
    if (probleem) return fout(probleem, probleem.includes("tekens") || probleem.includes("Schrijf") || probleem.includes("Plak") ? "tekst" : undefined);
    await schrijf(db().from("ai_voorbeelden").insert({
      soort: v.soort, event_type: v.event_type || null, tekst: v.tekst, situatie: v.situatie || null,
      oordeel: v.oordeel === "goed" || v.oordeel === "fout" ? v.oordeel : null, bron: "handmatig", door,
    }));
    await log(`AI-voorbeeld toegevoegd (${v.soort})`, door, "info", { actie: "ai.voorbeeld" });
    return ok("Toegevoegd. De bot gebruikt het binnen 2 minuten.");
  }, vereisEigenaar);
}

/** Een hele stapel oude berichten in één keer als voorbeeld bewaren. Alles of niets, dubbele slaan we over. */
export async function importeerVoorbeelden(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/ai", async (door) => {
    const regels = leesImport(String(fd.get("berichten") ?? ""));
    if (!regels.length) return fout("Vink minstens één bericht aan.");
    if (regels.length > MAX_IMPORT) return fout(`Maximaal ${MAX_IMPORT} berichten per keer. Bewaar eerst een deel.`);
    const teksten = await metEmojis(regels.map((r) => r.tekst));
    const { data: bestaand, error } = await db().from("ai_voorbeelden").select("tekst");
    if (error) throw new Error(`Voorbeelden ophalen mislukt: ${error.message}`);
    const gezien = new Set((bestaand as { tekst: string }[]).map((b) => berichtSleutel(b.tekst)));
    const nieuw = [];
    for (const [i, r] of regels.entries()) {
      if (isHerkenning(r.soort)) return fout("Lessen voor screenshots voeg je los toe.");
      const probleem = controleerVoorbeeld({ ...r, tekst: teksten[i], oordeel: "" });
      if (probleem) return fout(`Bericht ${i + 1} ("${teksten[i].slice(0, 40)}…"): ${probleem}`);
      const sleutel = berichtSleutel(teksten[i]);
      if (gezien.has(sleutel)) continue;
      gezien.add(sleutel);
      nieuw.push({ soort: r.soort, event_type: r.event_type || null, tekst: teksten[i], bron: "handmatig", door });
    }
    const dubbel = regels.length - nieuw.length;
    if (!nieuw.length) return fout("Deze berichten staan er allemaal al in.");
    await schrijf(db().from("ai_voorbeelden").insert(nieuw));
    await log(`${nieuw.length} AI-voorbeelden geïmporteerd`, door, "info", { actie: "ai.voorbeeld", details: { aantal: nieuw.length, dubbel } });
    return ok(`${nieuw.length} ${nieuw.length === 1 ? "voorbeeld" : "voorbeelden"} bewaard${dubbel ? `, ${dubbel} dubbele overgeslagen` : ""}. De bot gebruikt ze binnen 2 minuten.`);
  }, vereisEigenaar);
}

export async function wijzigVoorbeeld(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/ai", async (door) => {
    const id = tekst(fd, "id");
    const actie = tekst(fd, "actie");
    if (!id || !["aan", "uit", "verwijder"].includes(actie)) return fout("Onbekende actie.");
    if (actie === "verwijder") {
      await schrijf(db().from("ai_voorbeelden").delete().eq("id", id));
      await log("AI-voorbeeld verwijderd", door, "info", { actie: "ai.voorbeeld" });
      return ok("Verwijderd.");
    }
    await schrijf(db().from("ai_voorbeelden").update({ actief: actie === "aan" }).eq("id", id));
    return ok(actie === "aan" ? "Staat weer aan." : "Staat uit; de AI gebruikt het niet meer.");
  }, vereisEigenaar);
}

/** De bot leest een Discord-kanaal en bewaart de berichten als voorbeeld (alleen de eigenaar). */
export async function leesKanaalVoorbeelden(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/ai", async (door) => {
    const kanaal = tekst(fd, "kanaal_id");
    if (!/^\d{17,20}$/.test(kanaal)) return fout("Kies een kanaal.", "kanaal_id");
    await schrijf(db().from("bot_opdrachten").insert({ soort: "voorbeelden_lezen", aangevraagd_door: door, payload: { kanaal_id: kanaal, door } }));
    await log("Voorbeelden uit een Discord-kanaal laten inlezen", door, "info", { actie: "ai.voorbeeld" });
    return ok("De bot leest de laatste 200 berichten. Ververs over een halve minuut.");
  }, vereisEigenaar);
}
