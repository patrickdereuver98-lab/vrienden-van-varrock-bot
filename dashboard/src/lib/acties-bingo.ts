"use server";

import { lengte, MAX_CONCEPT } from "@/lib/domein/bericht";
import { metEmoji } from "@/lib/emoji-tekst";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { vereisBeheerder } from "@/lib/auth";
import { bingoStaffRol, laatsteKanalenTaak, serverRollen } from "@/lib/data";
import {
  MAX_GROOTTE, MIN_GROOTTE, gewijzigdeTegels, heeftKanalen, leesPlanning, parseVakjes, startProblemen, tegelStand, vakjesAlsTekst, type Bingo, type BingoTeam, type BingoVakje,
} from "@/lib/domein/bingo";
import { MAX_PRIJZEN } from "@/lib/domein/events";
import { bewaarLes, lesMelding } from "@/lib/ai-les";
import { STANDAARDTEAM, leesTeams, teamsAfdruk } from "@/lib/domein/teamindeling";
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

/** Laat de bot de teamkanalen maken, bijwerken of verwijderen. Eén wachtende opdracht per soort is genoeg. */
async function kanalenOpdracht(door: string, bingoId: string, actie: "maak" | "bijwerken" | "verwijder") {
  const payload = { bingo_id: bingoId, actie };
  const { count } = await db().from("bot_opdrachten").select("id", { count: "exact", head: true })
    .eq("soort", "bingo_kanalen").eq("status", "wachtend").contains("payload", payload);
  if (!count) await schrijf(db().from("bot_opdrachten").insert({ soort: "bingo_kanalen", aangevraagd_door: door, payload }));
}

/** Prijs per plek; een lege plek ertussen blijft staan, anders schuiven de prijzen op. */
function leesPrijzen(fd: FormData) {
  const lijst = fd.getAll("prijs").map((p) => String(p).trim().slice(0, 60)).slice(0, MAX_PRIJZEN);
  while (lijst.length && !lijst[lijst.length - 1]) lijst.pop();
  return lijst;
}

/** "Opslaan en verder": na een gelukte actie door naar de volgende stap. Buiten `beveiligd`: redirect gooit bewust. */
function verder(fd: FormData, id: string, resultaat: ActieResultaat): ActieResultaat {
  const stap = tekst(fd, "verder");
  if (resultaat?.ok && /^[a-z]+$/.test(stap)) redirect(`${pad(id)}?tab=opzet&stap=${stap}`);
  return resultaat;
}

/** Nieuwe bingo (concept) met één standaardteam; daarna door naar de items. */
export async function maakBingo(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const door = await vereisBeheerder();
  const titel = tekst(fd, "titel").slice(0, 80);
  const grootte = Number(tekst(fd, "grootte"));
  if (!titel) return fout("Geef de bingo een titel.");
  if (!Number.isInteger(grootte) || grootte < MIN_GROOTTE || grootte > MAX_GROOTTE) return fout("Kies een kaartgrootte.");
  const gelezen = leesPlanning(tekst(fd, "start_op"), tekst(fd, "eind_op"), { moetToekomst: true });
  if ("fout" in gelezen) return fout(gelezen.fout, gelezen.veld);
  const { data, error } = await db().from("bingos")
    .insert({ titel, grootte, door, ...gelezen.planning, prijzen: leesPrijzen(fd) }).select("id").single();
  if (error || !data) return fout("Opslaan mislukt. Probeer het opnieuw.");
  await db().from("bingo_teams").insert({ bingo_id: data.id, naam: STANDAARDTEAM });
  await log(`Bingo aangemaakt: ${titel}`, door);
  revalidatePath("/", "layout"); // ook de pagina's die de browser nog bewaart
  redirect(`${pad(data.id)}?tab=opzet&stap=items`); // buiten try/catch: redirect gooit bewust
}

/** Stap Kaart: titel, grootte, start en einde, prijzen. */
export async function slaBingoOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return verder(fd, id, await beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    const titel = tekst(fd, "titel").slice(0, 80);
    if (!titel) return fout("Geef de bingo een titel.", "titel");
    const velden: Record<string, unknown> = { titel, updated_at: new Date().toISOString() };
    if (fd.has("prijs")) velden.prijzen = leesPrijzen(fd);
    if (fd.has("eind_op")) {
      const gelezen = leesPlanning(tekst(fd, "start_op"), tekst(fd, "eind_op"), { moetToekomst: bingo.status !== "afgelopen" });
      if ("fout" in gelezen) return fout(gelezen.fout, gelezen.veld);
      Object.assign(velden, gelezen.planning);
    }
    const grootte = Number(tekst(fd, "grootte") || bingo.grootte);
    if (grootte !== bingo.grootte) {
      if (bingo.status !== "concept") return fout("De kaartgrootte kan alleen voor de start veranderen.");
      if (!(Number.isInteger(grootte) && grootte >= MIN_GROOTTE && grootte <= MAX_GROOTTE)) return fout("Kies een kaartgrootte.");
      velden.grootte = grootte;
      // Vakjes die niet meer op de kaart passen, gaan weg.
      await schrijf(db().from("bingo_vakjes").delete().eq("bingo_id", id).gte("positie", grootte * grootte));
    }
    await schrijf(db().from("bingos").update(velden).eq("id", id));
    await log(`Bingo bijgewerkt: ${titel}`, door);
    return ok("Opgeslagen.");
  }));
}

/** Stap Starten: hoe streng de herkenning is. */
export async function slaHerkenningOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    const drempel = Number(tekst(fd, "drempel")) / 100;
    if (!(drempel >= 0.5 && drempel <= 1)) return fout("De drempel moet tussen 50 en 100% liggen.", "drempel");
    await schrijf(db().from("bingos").update({
      drempel, automatisch: fd.get("automatisch") === "on", updated_at: new Date().toISOString(),
    }).eq("id", id));
    await log(`Herkenning van de bingo bijgewerkt: ${bingo.titel}`, door);
    return ok("Opgeslagen.");
  });
}

export async function slaVakjesOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return verder(fd, id, await beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    if (bingo.status === "afgelopen") return fout("Deze bingo is afgelopen.");
    const { vakjes, fout: melding } = parseVakjes(String(fd.get("vakjes") ?? ""), bingo.grootte);
    if (melding) return fout(melding);
    // Heeft een collega de tegels intussen aangepast, dan zou dit oude scherm die wijziging terugdraaien.
    if (fd.has("vakjes_was") && fd.get("bevestigd") !== "ja") {
      const nu = await schrijf<BingoVakje[]>(db().from("bingo_vakjes").select("*").eq("bingo_id", id));
      if (tekst(fd, "vakjes_was").replace(/\r\n/g, "\n") !== vakjesAlsTekst(nu ?? [])) {
        return { ok: false, houd: true, toch: "Toch deze tegels bewaren",
          bericht: "Iemand anders heeft de tegels intussen aangepast. Ververs de pagina om die te zien, of bewaar toch wat hier staat." };
      }
    }
    // Vraagt een tegel nu andere items, dan vervallen de vinkjes zonder item (die maakten de hele tegel af).
    // Eerst losmaken: mislukt het opslaan daarna, dan blijft er geen verkeerd vinkje achter.
    const oud = bingo.status === "actief"
      ? await schrijf<BingoVakje[]>(db().from("bingo_vakjes").select("*").eq("bingo_id", id)) : [];
    const anders = new Set(gewijzigdeTegels(oud ?? [], vakjes));
    const geraakt = (oud ?? []).filter((v) => anders.has(v.positie)).map((v) => v.id);
    let vervallen = 0;
    if (geraakt.length) {
      const rijen = await schrijf<unknown[]>(db().from("bingo_inzendingen")
        .update({ vakje_id: null, status: "afgekeurd", reden: "Tegel gewijzigd" })
        .eq("bingo_id", id).eq("status", "goedgekeurd").is("item", null).in("vakje_id", geraakt).select("id"));
      vervallen = rijen?.length ?? 0;
    }
    // Upsert op positie: bestaande vakjes houden hun id, dus afgevinkte vakjes blijven afgevinkt.
    await schrijf(db().from("bingo_vakjes").upsert(
      vakjes.map((v, positie) => ({ bingo_id: id, positie, naam: v.naam, aliassen: v.aliassen, eis: v.eis })),
      { onConflict: "bingo_id,positie" },
    ));
    if (fd.get("voorstel_wissen") === "ja") await schrijf(db().from("bingos").update({ voorstel: null }).eq("id", id));
    const erbij = vervallen ? ` ${vervallen} ${vervallen === 1 ? "vinkje" : "vinkjes"} op gewijzigde tegels ${vervallen === 1 ? "is" : "zijn"} vervallen.` : "";
    await log(`Bingokaart bijgewerkt: ${bingo.titel} (${vakjes.length} tegels).${erbij}`, door);
    return ok(`${vakjes.length} tegels opgeslagen.${erbij}`);
  }));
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

/**
 * Stap Teams: alle teams met naam, rol en leden in één keer. Teams die niet meer in de lijst staan gaan weg,
 * behalve als er al vakjes voor zijn afgevinkt of als ze nog Discord-kanalen hebben.
 */
export async function slaTeamsOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const bingoId = tekst(fd, "bingo_id");
  return verder(fd, bingoId, await beveiligd(pad(bingoId), async (door) => {
    const bingo = await haalBingo(bingoId);
    if (!bingo) return fout("Bingo niet gevonden.");
    if (bingo.status === "afgelopen") return fout("Deze bingo is afgelopen.");
    const { data, error } = await db().from("bingo_teams").select("*").eq("bingo_id", bingoId);
    if (error) return fout("De teams konden niet worden gelezen. Probeer het opnieuw.");
    const bestaand = data as BingoTeam[];
    // De hele indeling gaat in één keer; heeft een collega of /bingo team hem intussen aangepast, dan niet overschrijven.
    if (fd.has("teams_was") && tekst(fd, "teams_was") !== teamsAfdruk(bestaand)) {
      return { ok: false, houd: true, bericht: "De teams zijn intussen door iemand anders aangepast. Noteer wat je wilde wijzigen, laad de pagina opnieuw en pas het dan aan." };
    }
    const invoer = leesTeams(tekst(fd, "teams"), bestaand.map((t) => t.id));
    if ("fout" in invoer) return fout(invoer.fout);
    const { teams } = invoer;

    const weg = bestaand.filter((t) => !teams.some((n) => n.id === t.id));
    if (weg.length) {
      const metKanalen = weg.find(heeftKanalen);
      if (metKanalen) return fout(`Team ${metKanalen.naam} heeft nog Discord-kanalen en kan daarom niet weg.`);
      const { count, error: telFout } = await db().from("bingo_inzendingen").select("id", { count: "exact", head: true })
        .in("team_id", weg.map((t) => t.id)).eq("status", "goedgekeurd");
      if (telFout) return fout("De inzendingen konden niet worden gecontroleerd. Probeer het opnieuw.");
      if (count) return fout("Een team dat je weghaalt heeft al afgevinkte vakjes; dat kan niet meer.");
      await schrijf(db().from("bingo_teams").delete().eq("bingo_id", bingoId).in("id", weg.map((t) => t.id)));
    }
    // Wisselen of schuiven teams van naam, dan botsen ze onderweg: geef alle hernoemde teams eerst een tijdelijke naam.
    const oudeNaam = new Map(bestaand.map((t) => [t.id, t.naam]));
    const hernoemd = teams.filter((t) => t.id && oudeNaam.get(t.id) !== t.naam);
    if (teams.some((t) => hernoemd.some((h) => h !== t && oudeNaam.get(h.id!) === t.naam))) {
      for (const t of hernoemd) {
        await schrijf(db().from("bingo_teams").update({ naam: `~${t.id}` }).eq("id", t.id!).eq("bingo_id", bingoId));
      }
    }
    for (const t of teams) {
      const rij = { bingo_id: bingoId, naam: t.naam, rol_id: t.rol_id, leden: t.leden };
      await schrijf(t.id
        ? db().from("bingo_teams").update(rij).eq("id", t.id).eq("bingo_id", bingoId)
        : db().from("bingo_teams").insert(rij));
    }
    const kanalen = bestaand.some(heeftKanalen);
    // Loopt de bingo al, dan krijgt een nieuw team meteen eigen kanalen; anders komen die bij de start.
    if (kanalen) await kanalenOpdracht(door, bingoId, bingo.status === "actief" && bingo.team_kanalen ? "maak" : "bijwerken");
    const leden = teams.reduce((s, t) => s + t.leden.length, 0);
    await log(`Bingoteams opgeslagen: ${bingo.titel} (${teams.length} teams, ${leden} leden)`, door);
    return ok(`${teams.length === 1 ? "1 team" : `${teams.length} teams`} opgeslagen met ${leden === 1 ? "1 lid" : `${leden} leden`}.${
      kanalen ? " De bot werkt de teamkanalen binnen een minuut bij." : ""}`);
  }));
}

/** Stap Kanalen: wel of geen eigen kanalen per team, en welke staff daarin meekijkt. */
export async function slaKanaalKeuzeOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return verder(fd, id, await beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    const rol = tekst(fd, "staffrol");
    const naam = rol ? (await serverRollen()).find((r) => r.id === rol)?.naam : undefined;
    if (rol && (!naam || naam === "@everyone")) return fout("Kies een rol uit de lijst.", "staffrol");
    const aan = fd.get("team_kanalen") === "on";
    const { data: teams, error } = await db().from("bingo_teams").select("kanalen").eq("bingo_id", id);
    if (error) return fout("De teams konden niet worden gelezen. Probeer het opnieuw.");
    const andereRol = (await bingoStaffRol()) !== (rol || null);
    // Zonder rij geldt de standaard (General); de kolom value mag niet leeg zijn.
    await schrijf(rol
      ? db().from("bot_settings").upsert({ key: "bingo_staff_vanaf_rol", value: rol, updated_at: new Date().toISOString() })
      : db().from("bot_settings").delete().eq("key", "bingo_staff_vanaf_rol"));
    await schrijf(db().from("bingos").update({ team_kanalen: aan, updated_at: new Date().toISOString() }).eq("id", id));
    const bijwerken = andereRol && (teams as Pick<BingoTeam, "kanalen">[]).some(heeftKanalen);
    if (bijwerken) await kanalenOpdracht(door, id, "bijwerken");
    await log(`Teamkanalen van ${bingo.titel}: ${aan ? `aan, staff vanaf ${naam ?? "General"}` : "uit"}`, door);
    return ok(bijwerken ? "Opgeslagen. De bot past de rechten van de teamkanalen binnen een minuut aan." : "Opgeslagen.");
  }));
}

/** Teamkanalen nu laten maken of bijwerken, of ze na afloop opruimen. */
export async function teamKanalenActie(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    if (tekst(fd, "actie") === "verwijder") {
      if (bingo.status === "actief") return fout("Stop de bingo eerst.");
      await kanalenOpdracht(door, id, "verwijder");
      await log(`Teamkanalen verwijderen: ${bingo.titel}`, door);
      return ok("De bot verwijdert de kanalen binnen een minuut. Ververs daarna de pagina.");
    }
    if (bingo.status === "afgelopen") return fout("Deze bingo is afgelopen.");
    await kanalenOpdracht(door, id, "maak");
    await log(`Teamkanalen maken: ${bingo.titel}`, door);
    return ok("De bot maakt de kanalen binnen een minuut. Ververs daarna de pagina.");
  });
}

/** Start, stop, of kaarten opnieuw plaatsen. */
export async function bingoActie(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const id = tekst(fd, "id");
  return beveiligd(pad(id), async (door) => {
    const bingo = await haalBingo(id);
    if (!bingo) return fout("Bingo niet gevonden.");
    const actie = tekst(fd, "actie");
    if (actie === "start" || actie === "tekst") {
      if (bingo.status !== "concept") return fout("Deze bingo is al gestart.");
      const aankondiging = await metEmoji(String(fd.get("aankondiging") ?? "").replace(/\r\n/g, "\n").trim());
      if (!aankondiging) return fout("Schrijf het startbericht.", "aankondiging");
      if (lengte(aankondiging) > MAX_CONCEPT) return fout(`Het startbericht is te lang (maximaal ${MAX_CONCEPT} tekens).`, "aankondiging");
      await schrijf(db().from("bingos").update({ aankondiging, updated_at: new Date().toISOString() }).eq("id", id));
      if (actie === "tekst") return ok("Bewaard. Er is nog niets geplaatst.");
      const [{ data: vakjes }, { data: teams }] = await Promise.all([
        db().from("bingo_vakjes").select("id").eq("bingo_id", id),
        db().from("bingo_teams").select("naam,leden,rol_id").eq("bingo_id", id),
      ]);
      const problemen = startProblemen({ ...bingo, aankondiging }, vakjes ?? [], (teams ?? []) as Pick<BingoTeam, "naam" | "leden" | "rol_id">[]);
      if (problemen.length) return fout(problemen.join(" "));
      const nu = new Date().toISOString();
      // Klikken twee mensen tegelijk, dan start alleen de eerste hem. Anders staat het startbericht er twee keer.
      const res = await db().from("bingos").update({ status: "actief", gestart_op: nu, updated_at: nu })
        .eq("id", id).eq("status", "concept").select("id");
      if (res.error?.code === "23505") return fout("Er loopt al een andere bingo. Stop die eerst.");
      const gestart = await schrijf<unknown[]>(Promise.resolve(res));
      if (!gestart?.length) return fout("Deze bingo is al gestart.");
      await kaartOpdracht(door, { bingo_id: id, start: true });
      await log(`Bingo gestart: ${bingo.titel}`, door);
      return ok("Gestart. De bot zet binnen een minuut alles klaar in Discord.");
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
      return ok("De bot plaatst de kaarten binnen een minuut in Discord.");
    }
    return fout("Onbekende actie.");
  });
}

export async function verwijderBingo(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const door = await vereisBeheerder();
  const bingo = await haalBingo(tekst(fd, "id"));
  if (!bingo) return fout("Bingo niet gevonden.");
  if (bingo.status === "actief") return fout("Stop de bingo eerst.");
  const { data: teams, error: teamFout } = await db().from("bingo_teams").select("kanalen").eq("bingo_id", bingo.id);
  if (teamFout) return fout("De teams konden niet worden gelezen. Probeer het opnieuw.");
  if ((teams as Pick<BingoTeam, "kanalen">[]).some(heeftKanalen)) {
    return fout("Verwijder eerst de teamkanalen bij stap Kanalen, anders blijven ze in Discord staan.");
  }
  const taak = await laatsteKanalenTaak(bingo.id);
  if (taak && ["wachtend", "bezig"].includes(taak.status)) return fout("De bot is nog met de teamkanalen bezig. Probeer het over een minuut opnieuw.");
  const { error } = await db().from("bingos").delete().eq("id", bingo.id);
  if (error) return fout(`Verwijderen mislukt: ${error.message}`);
  await log(`Bingo verwijderd: ${bingo.titel}`, door);
  revalidatePath("/", "layout"); // ook de pagina's die de browser nog bewaart
  redirect("/events?soort=BINGO");
}

/** Inzending goedkeuren (eventueel met ander vakje/team) of afkeuren; de bot antwoordt in Discord. */
export async function beoordeel(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const bingoId = tekst(fd, "bingo_id");
  return beveiligd(pad(bingoId), async (door) => {
    const id = tekst(fd, "id");
    const { data: inz } = await db().from("bingo_inzendingen").select("*").eq("id", id).eq("bingo_id", bingoId).maybeSingle();
    if (!inz) return fout("Inzending niet gevonden.");
    if (fd.get("alleen_open") && inz.status !== "twijfel") return fout("Deze is al beoordeeld, bv. door iemand anders.");
    if ((await haalBingo(bingoId))?.status !== "actief") return fout("Deze bingo loopt niet meer; een besluit telt niet meer mee.");
    const goed = tekst(fd, "besluit") === "goed";
    // Keuze "vakje::item"; zonder item telt de inzending voor de hele tegel.
    const [vakjeId = "", item = ""] = tekst(fd, "keuze").split("::");
    const aantal = Math.max(1, Math.min(1000, Math.round(Number(tekst(fd, "aantal")) || 1)));
    const teamId = tekst(fd, "team_id") || inz.team_id;
    if (goed && (!vakjeId || !teamId)) return fout("Kies de tegel en het team.");
    if (goed) {
      const { data: team } = await db().from("bingo_teams").select("id").eq("id", teamId).eq("bingo_id", bingoId).maybeSingle();
      if (!team) return fout("Dat team hoort niet bij deze bingo.");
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
    // Alleen als de status nog is wat we lazen: twee mensen tegelijk geven geen dubbele bot-opdracht.
    const gewijzigd = await schrijf<unknown[]>(db().from("bingo_inzendingen").update({
      status: goed ? "goedgekeurd" : "afgekeurd", vakje_id: goed ? vakjeId : inz.vakje_id, team_id: teamId, reden,
      item: goed ? item || null : inz.item, aantal: goed ? aantal : inz.aantal ?? 1,
      beoordeeld_door: door, beoordeeld_op: new Date().toISOString(),
    }).eq("id", id).eq("status", inz.status).select("id"));
    if (!gewijzigd?.length) return fout("Deze is net al beoordeeld, bv. door iemand anders.");
    if (inz.message_id && fd.get("melden") !== "nee") await kaartOpdracht(door, { bingo_id: bingoId, inzending_id: id });
    revalidatePath("/nakijken");
    await log(`Bingo-inzending ${goed ? "goedgekeurd" : "afgekeurd"} (${inz.naam ?? "onbekend"})`, door);
    const les = await bewaarLes("bingo", tekst(fd, "les"), goed, door);
    return ok((goed ? "Goedgekeurd; de bot antwoordt met de nieuwe kaart in Discord." : "Afgekeurd.")
      + lesMelding[les]);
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
    const [{ data: team }, { data: vakje }] = await Promise.all([
      db().from("bingo_teams").select("id").eq("id", teamId).eq("bingo_id", bingoId).maybeSingle(),
      db().from("bingo_vakjes").select("id").eq("id", vakjeId).eq("bingo_id", bingoId).maybeSingle(),
    ]);
    if (!team || !vakje) return fout("Dat team of vakje hoort niet bij deze bingo.");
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
