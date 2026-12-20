"use server";

import { redirect } from "next/navigation";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { vereisBeheerder } from "@/lib/auth";
import {
  MAX_GROOTTE, MIN_GROOTTE, parseVakjes, startProblemen, tegelStand, type Bingo, type BingoVakje,
} from "@/lib/domein/bingo";
import { bewaarLes } from "@/lib/ai-les";
import { db } from "@/lib/supabase/admin";

const pad = (id: string) => `/bingo/${id}`;

async function haalBingo(id: string): Promise<Bingo | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await db().from("bingos").select("*").eq("id", id).maybeSingle();
  return (data as Bingo | null) ?? null;
}

async function kaartOpdracht(door: string, payload: Record<string, unknown>) {
  await schrijf(db().from("bot_opdrachten").insert({ soort: "bingo_kaart", aangevraagd_door: door, payload }));
}

function rolId(invoer: string): string | null | "fout" {
  const schoon = invoer.replace(/[<@&>]/g, "").trim();
  if (!schoon) return null;
  return /^\d{17,20}$/.test(schoon) ? schoon : "fout";
}

/** Nieuwe bingo (concept) met één standaardteam; daarna naar de bingopagina. */
export async function maakBingo(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const door = await vereisBeheerder();
  const titel = tekst(fd, "titel").slice(0, 80);
  const grootte = Number(tekst(fd, "grootte"));
  if (!titel) return fout("Geef de bingo een titel.");
  if (!Number.isInteger(grootte) || grootte < MIN_GROOTTE || grootte > MAX_GROOTTE) return fout("Kies een kaartgrootte.");
  const { data, error } = await db().from("bingos").insert({ titel, grootte, door }).select("id").single();
  if (error || !data) return fout("Opslaan mislukt. Probeer het opnieuw.");
  await db().from("bingo_teams").insert({ bingo_id: data.id, naam: "Clan" });
  await log(`Bingo aangemaakt: ${titel}`, door);
  redirect(pad(data.id)); // buiten try/catch: redirect gooit bewust
}

export async function slaBingoOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    const titel = tekst(fd, "titel").slice(0, 80);
    const drempel = Number(tekst(fd, "drempel")) / 100;
    if (!titel) return fout("Geef de bingo een titel.");
    if (!(drempel >= 0.5 && drempel <= 1)) return fout("De drempel moet tussen 50 en 100% liggen.");
    const velden: Record<string, unknown> = {
      titel, drempel, automatisch: fd.get("automatisch") === "on", updated_at: new Date().toISOString(),
    };
    const grootte = Number(tekst(fd, "grootte") || bingo.grootte);
    if (grootte !== bingo.grootte) {
      if (bingo.status !== "concept") return fout("De kaartgrootte kan alleen voor de start veranderen.");
      if (!(grootte >= MIN_GROOTTE && grootte <= MAX_GROOTTE)) return fout("Kies een kaartgrootte.");
      velden.grootte = grootte;
      // Vakjes die niet meer op de kaart passen, gaan weg.
      await schrijf(db().from("bingo_vakjes").delete().eq("bingo_id", id).gte("positie", grootte * grootte));
    }
    await schrijf(db().from("bingos").update(velden).eq("id", id));
    await log(`Bingo bijgewerkt: ${titel}`, door);
    return ok("Opgeslagen.");
  });
}

export async function slaVakjesOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    if (bingo.status === "afgelopen") return fout("Deze bingo is afgelopen.");
    const { vakjes, fout: melding } = parseVakjes(String(fd.get("vakjes") ?? ""), bingo.grootte);
    if (melding) return fout(melding);
    // Upsert op positie: bestaande vakjes houden hun id, dus afgevinkte vakjes blijven afgevinkt.
    await schrijf(db().from("bingo_vakjes").upsert(
      vakjes.map((v, positie) => ({ bingo_id: id, positie, naam: v.naam, aliassen: v.aliassen, eis: v.eis })),
      { onConflict: "bingo_id,positie" },
    ));
    if (fd.get("voorstel_wissen") === "ja") await schrijf(db().from("bingos").update({ voorstel: null }).eq("id", id));
    await log(`Bingokaart bijgewerkt: ${bingo.titel} (${vakjes.length} tegels)`, door);
    return ok(`${vakjes.length} tegels opgeslagen.`);
  });
}

const PLAATJE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MAX_PLAATJE = 3.5 * 1024 * 1024;

/** Kaartplaatje uploaden (de bot tekent de voortgang eroverheen), de kopregel-instelling wijzigen of verwijderen. */
export async function slaAchtergrondOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    if (tekst(fd, "actie") === "verwijder") {
      if (bingo.achtergrond) await db().storage.from("bingo").remove([bingo.achtergrond]);
      await schrijf(db().from("bingos").update({ achtergrond: null }).eq("id", id));
      await log(`Kaartplaatje verwijderd: ${bingo.titel}`, door);
      return ok("Plaatje verwijderd; de bot tekent weer een eigen kaart.");
    }
    const velden: Record<string, unknown> = { achtergrond_kop: fd.get("kop") === "on", updated_at: new Date().toISOString() };
    const bestand = fd.get("plaatje");
    if (bestand instanceof File && bestand.size > 0) {
      const ext = PLAATJE_TYPES[bestand.type];
      if (!ext) return fout("Kies een PNG-, JPG- of WebP-plaatje.");
      if (bestand.size > MAX_PLAATJE) return fout("Het plaatje is te groot (maximaal 3,5 MB).");
      const nieuw = `${id}/kaart-${Date.now()}.${ext}`;
      const { error } = await db().storage.from("bingo").upload(nieuw, await bestand.arrayBuffer(), { contentType: bestand.type });
      if (error) return fout(`Uploaden mislukt: ${error.message}`);
      if (bingo.achtergrond) await db().storage.from("bingo").remove([bingo.achtergrond]);
      velden.achtergrond = nieuw;
    } else if (!bingo.achtergrond) {
      return fout("Kies eerst een plaatje.");
    }
    await schrijf(db().from("bingos").update(velden).eq("id", id));
    await log(`Kaartplaatje bijgewerkt: ${bingo.titel}`, door);
    return ok(velden.achtergrond ? "Plaatje opgeslagen." : "Opgeslagen.");
  });
}

/** De bot laat Gemini de tegels uit het kaartplaatje lezen; het voorstel verschijnt hier om na te kijken. */
export async function leesKaart(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    if (!bingo.achtergrond) return fout("Upload eerst een kaartplaatje.");
    await schrijf(db().from("bot_opdrachten").insert({ soort: "bingo_lezen", aangevraagd_door: door, payload: { bingo_id: id } }));
    return ok("De bot leest de kaart. Ververs de pagina over een halve minuut voor het voorstel.");
  });
}

export async function wisVoorstel(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(pad(id), async (door) => {
    await schrijf(db().from("bingos").update({ voorstel: null }).eq("id", id));
    await log("Tegelvoorstel van de bingokaart weggegooid", door, "info", { actie: "bingo.voorstel_wissen", details: { bingo_id: id } });
    return ok("Voorstel weggegooid.");
  });
}

export async function slaTeamOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const bingoId = tekst(fd, "bingo_id");
  return beveiligd(pad(bingoId), async (door) => {
    const teamId = tekst(fd, "id");
    const naam = tekst(fd, "naam").slice(0, 40);
    const rol = rolId(tekst(fd, "rol_id"));
    if (!naam) return fout("Geef het team een naam.");
    if (rol === "fout") return fout("Dat is geen geldige rol-ID (17 tot 20 cijfers).");
    const rij = { bingo_id: bingoId, naam, rol_id: rol };
    const res = teamId
      ? await db().from("bingo_teams").update(rij).eq("id", teamId).eq("bingo_id", bingoId)
      : await db().from("bingo_teams").insert(rij);
    if (res.error?.code === "23505") return fout("Er is al een team met die naam.");
    await schrijf(Promise.resolve(res));
    await log(`Bingoteam ${teamId ? "bijgewerkt" : "toegevoegd"}: ${naam}`, door);
    return ok("Team opgeslagen.");
  });
}

/** Teamindeling uit het dashboard: per team de Discord-ID's van de leden (vervangt de oude lijst). */
export async function slaTeamIndelingOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const bingoId = tekst(fd, "bingo_id");
  return beveiligd(pad(bingoId), async (door) => {
    const bingo = await haalBingo(bingoId);
    if (!bingo) return fout("Bingo niet gevonden.");
    if (bingo.status === "afgelopen") return fout("Deze bingo is afgelopen.");
    let indeling: Record<string, string[]>;
    try { indeling = JSON.parse(tekst(fd, "indeling") || "{}"); } catch { return fout("De indeling is niet goed doorgekomen. Probeer het opnieuw."); }
    const { data: teams } = await db().from("bingo_teams").select("id").eq("bingo_id", bingoId);
    const geldig = new Set((teams ?? []).map((t) => t.id as string));
    const gezien = new Set<string>();
    for (const [teamId, leden] of Object.entries(indeling)) {
      if (!geldig.has(teamId) || !Array.isArray(leden)) return fout("Een van de teams bestaat niet meer. Ververs de pagina.");
      for (const id of leden) {
        if (typeof id !== "string" || !/^\d{17,20}$/.test(id)) return fout("Ongeldig Discord-ID in de indeling.");
        if (gezien.has(id)) return fout("Iemand staat in twee teams.");
        gezien.add(id);
      }
    }
    for (const teamId of geldig) {
      await schrijf(db().from("bingo_teams").update({ leden: indeling[teamId] ?? [] }).eq("id", teamId).eq("bingo_id", bingoId));
    }
    await log(`Bingoteams ingedeeld: ${bingo.titel} (${gezien.size} leden)`, door);
    return ok(`Indeling opgeslagen: ${gezien.size} ${gezien.size === 1 ? "lid" : "leden"} in ${geldig.size} teams.`);
  });
}

export async function verwijderTeam(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const bingoId = tekst(fd, "bingo_id");
  return beveiligd(pad(bingoId), async (door) => {
    const { count } = await db().from("bingo_inzendingen").select("id", { count: "exact", head: true })
      .eq("team_id", tekst(fd, "id")).eq("status", "goedgekeurd");
    if (count) return fout("Dit team heeft al afgevinkte vakjes; verwijderen kan niet meer.");
    await schrijf(db().from("bingo_teams").delete().eq("id", tekst(fd, "id")).eq("bingo_id", bingoId));
    await log("Bingoteam verwijderd", door);
    return ok("Team verwijderd.");
  });
}

/** Start, stop, of kaarten opnieuw plaatsen. */
export async function bingoActie(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    const actie = tekst(fd, "actie");
    if (actie === "start") {
      if (bingo.status !== "concept") return fout("Deze bingo is al gestart.");
      const [{ data: vakjes }, { data: teams }] = await Promise.all([
        db().from("bingo_vakjes").select("id").eq("bingo_id", id),
        db().from("bingo_teams").select("id").eq("bingo_id", id),
      ]);
      const problemen = startProblemen(bingo, vakjes ?? [], teams ?? []);
      if (problemen.length) return fout(problemen.join(" "));
      const nu = new Date().toISOString();
      const res = await db().from("bingos").update({ status: "actief", gestart_op: nu, updated_at: nu }).eq("id", id);
      if (res.error?.code === "23505") return fout("Er loopt al een andere bingo. Stop die eerst.");
      await schrijf(Promise.resolve(res));
      await kaartOpdracht(door, { bingo_id: id, start: true });
      await log(`Bingo gestart: ${bingo.titel}`, door);
      return ok("Gestart. De bot plaatst de kaarten binnen 30 seconden in #bingo.");
    }
    if (actie === "stop") {
      if (bingo.status !== "actief") return fout("Deze bingo loopt niet.");
      const nu = new Date().toISOString();
      // De bot ziet de lege uitslag, legt de eindstand vast en maakt van het live scorebord de eindstand.
      await schrijf(db().from("bingos").update({ status: "afgelopen", geeindigd_op: nu, uitslag: null, updated_at: nu }).eq("id", id));
      await log(`Bingo gestopt: ${bingo.titel}`, door);
      return ok("Gestopt. De bot zet binnen een minuut de eindstand in #bingo en bewaart hem in de geschiedenis.");
    }
    if (actie === "kaarten") {
      await kaartOpdracht(door, { bingo_id: id });
      return ok("De bot plaatst de kaarten binnen 30 seconden in #bingo.");
    }
    return fout("Onbekende actie.");
  });
}

export async function verwijderBingo(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const door = await vereisBeheerder();
  const bingo = await haalBingo(tekst(fd, "id"));
  if (!bingo) return fout("Bingo niet gevonden.");
  if (bingo.status === "actief") return fout("Stop de bingo eerst.");
  const { error } = await db().from("bingos").delete().eq("id", bingo.id);
  if (error) return fout(`Verwijderen mislukt: ${error.message}`);
  await log(`Bingo verwijderd: ${bingo.titel}`, door);
  redirect("/bingo");
}

/** Inzending goedkeuren (eventueel met ander vakje/team) of afkeuren; de bot antwoordt in Discord. */
export async function beoordeel(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const bingoId = tekst(fd, "bingo_id");
  return beveiligd(pad(bingoId), async (door) => {
    const id = tekst(fd, "id");
    const { data: inz } = await db().from("bingo_inzendingen").select("*").eq("id", id).eq("bingo_id", bingoId).maybeSingle();
    if (!inz) return fout("Inzending niet gevonden.");
    const goed = tekst(fd, "besluit") === "goed";
    // Keuze "vakje::item"; zonder item telt de inzending voor de hele tegel.
    const [vakjeId = "", item = ""] = tekst(fd, "keuze").split("::");
    const aantal = Math.max(1, Math.min(1000, Math.round(Number(tekst(fd, "aantal")) || 1)));
    const teamId = tekst(fd, "team_id") || inz.team_id;
    if (goed && (!vakjeId || !teamId)) return fout("Kies de tegel en het team.");
    if (goed) {
      const [{ data: vakje }, { data: eerder }] = await Promise.all([
        db().from("bingo_vakjes").select("*").eq("id", vakjeId).eq("bingo_id", bingoId).maybeSingle(),
        db().from("bingo_inzendingen").select("item,aantal,naam").eq("team_id", teamId).eq("vakje_id", vakjeId)
          .eq("status", "goedgekeurd").neq("id", id),
      ]);
      if (!vakje) return fout("Tegel niet gevonden.");
      const stand = tegelStand(vakje as BingoVakje, (eerder ?? []).map((e) => ({ item: e.item, aantal: e.aantal ?? 1, naam: e.naam ?? "" })));
      if (stand.af) return fout("Die tegel is voor dit team al af.");
    }
    const reden = goed ? "Goedgekeurd door staff." : (tekst(fd, "reden").slice(0, 200) || "Afgekeurd door staff.");
    await schrijf(db().from("bingo_inzendingen").update({
      status: goed ? "goedgekeurd" : "afgekeurd", vakje_id: goed ? vakjeId : inz.vakje_id, team_id: teamId, reden,
      item: goed ? item || null : inz.item, aantal: goed ? aantal : inz.aantal ?? 1,
      beoordeeld_door: door, beoordeeld_op: new Date().toISOString(),
    }).eq("id", id));
    if (inz.message_id && fd.get("melden") !== "nee") await kaartOpdracht(door, { bingo_id: bingoId, inzending_id: id });
    await log(`Bingo-inzending ${goed ? "goedgekeurd" : "afgekeurd"} (${inz.naam ?? "onbekend"})`, door);
    const geleerd = await bewaarLes("bingo", tekst(fd, "les"), goed, door, inz.ai);
    return ok((goed ? "Goedgekeurd; de bot antwoordt met de nieuwe kaart in Discord." : "Afgekeurd.")
      + (geleerd ? " De les is bewaard voor de AI." : ""));
  });
}

/** Vakje met de hand aan- of uitvinken (bv. drop gezien in een call, of foutje herstellen). */
export async function wisselVakje(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const bingoId = tekst(fd, "bingo_id");
  return beveiligd(pad(bingoId), async (door) => {
    const teamId = tekst(fd, "team_id");
    const vakjeId = tekst(fd, "vakje_id");
    if (!teamId || !vakjeId) return fout("Kies een team en vakje.");
    const nu = new Date().toISOString();
    if (tekst(fd, "naar") === "uit") {
      await schrijf(db().from("bingo_inzendingen").update({
        status: "afgekeurd", reden: "Uitgevinkt door staff.", beoordeeld_door: door, beoordeeld_op: nu,
      }).eq("bingo_id", bingoId).eq("team_id", teamId).eq("vakje_id", vakjeId).eq("status", "goedgekeurd"));
      await log("Bingovakje uitgevinkt", door);
      return ok("Uitgevinkt.");
    }
    await schrijf(db().from("bingo_inzendingen").insert({
      bingo_id: bingoId, team_id: teamId, vakje_id: vakjeId, status: "goedgekeurd", bron: "handmatig", naam: door,
      reden: "Met de hand afgevinkt door staff.", beoordeeld_door: door, beoordeeld_op: nu,
    }));
    if (fd.get("plaatsen") === "ja") await kaartOpdracht(door, { bingo_id: bingoId, team_id: teamId });
    await log("Bingovakje met de hand afgevinkt", door);
    return ok("Afgevinkt.");
  });
}
