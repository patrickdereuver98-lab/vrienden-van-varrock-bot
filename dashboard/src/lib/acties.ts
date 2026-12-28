"use server";

import { redirect } from "next/navigation";

import { beveiligd, fout, log, ok, opVeld, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { huidigeToegang, isEigenaar, vereisEigenaar } from "@/lib/auth";
import { botStatus, instellingen, rankTiers, serverKanalen, serverRollen } from "@/lib/data";
import { knip, lengte, MAX_CONCEPT } from "@/lib/domein/bericht";
import { leesEventTeksten, MAX_EVENTTEKST, onbekendWoord, type EventTekstSleutel } from "@/lib/domein/eventteksten";
import { herhaalProbleem, leesDoel, legePlekTussen, MAX_LOCATIE, metSoort, prijzenUitVelden, valideerEvent } from "@/lib/domein/events";
import { alleenGewijzigd, gewijzigdeVelden } from "@/lib/domein/gewijzigd";
import {
  AI_FEATURE, ONDERDELEN, controleerBijnaam, controleerPrefix, geheelGetal, isOnderdeel, liveOverzicht, parseDiscordId,
  splitsInstellingen,
} from "@/lib/domein/instellingen";
import { wijzigingTekst, wijzigingen } from "@/lib/domein/logboek";
import { metricLabel } from "@/lib/domein/osrs";
import { alsFormulier, lidWijziging, type LidFormulier, type LidVelden } from "@/lib/domein/lidwijziging";
import { leesLadder } from "@/lib/domein/ranks";
import { definitie, maxLengte } from "@/lib/domein/teksten";
import { dagenTussen, lokaalNaarUtc, vandaagLokaal } from "@/lib/domein/tijd";
import { controleerServer } from "@/lib/domein/uitnodiging";
import { ruimNaVerlaging } from "@/lib/rank-verlagen";
import { vereisAdmin } from "@/lib/auth";
import { metEmoji } from "@/lib/emoji-tekst";
import { pingVelden } from "@/lib/ping";
import { db } from "@/lib/supabase/admin";

// Alle schrijfacties voor de bot. Elke actie controleert eerst de toegang
// (beveiligd → vereisBeheerder), valideert de invoer en schrijft een regel in het logboek.

// ------------------------------------------------------------------ events
export async function maakEvent(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  let nieuwId = "";
  const resultaat = await beveiligd("/events", async (door) => {
    const type = tekst(fd, "type");
    const titel = tekst(fd, "titel");
    const metric = tekst(fd, "metric");
    const start = lokaalNaarUtc(tekst(fd, "start"));
    const eind = lokaalNaarUtc(tekst(fd, "eind"));
    const probleem = valideerEvent(type, titel, metric, start, eind);
    if (probleem) return fout(probleem);
    // Alleen wat staff zelf in het veld zet komt in Discord.
    const aankondiging = await metEmoji(String(fd.get("aankondiging") ?? "").replace(/\r\n/g, "\n").trim());
    if (!aankondiging) return fout("Schrijf de aankondiging, of laat Gemini een voorstel doen.", "aankondiging");
    if (lengte(aankondiging) > MAX_CONCEPT) return fout(`De aankondiging is te lang (maximaal ${MAX_CONCEPT} tekens).`, "aankondiging");
    const teksten = leesEventTeksten(metric, (s) => String(fd.get(`tekst_${s}`) ?? ""));
    for (const [s, t] of Object.entries(teksten)) {
      const vreemd = onbekendWoord(s as EventTekstSleutel, String(t));
      if (vreemd) return fout(`${vreemd} vult de bot hier niet in. Haal het weg.`, `tekst_${s}`);
      const met = await metEmoji(String(t));
      if (lengte(met) > MAX_EVENTTEKST) return fout(`Een van de latere berichten is te lang (maximaal ${MAX_EVENTTEKST} tekens).`, `tekst_${s}`);
      teksten[s] = met;
    }
    const { doel, fout: doelFout } = leesDoel(tekst(fd, "doel"));
    if (doelFout || (doel && !metric)) return fout("Schrijf het doel als bv. 1m, 250k of 100.", "doel");
    const winnaars = Number(tekst(fd, "doel_winnaars")) || null;
    if (winnaars && (!Number.isInteger(winnaars) || winnaars < 1 || winnaars > 50)) return fout("Kies 1 tot 50 winnaars.", "doel_winnaars");
    const herhaal = fd.get("herhaal") === "ja";
    const herhaalFout = herhaal ? herhaalProbleem(type, start, eind, aankondiging, teksten) : null;
    if (herhaalFout) return fout(herhaalFout.tekst, herhaalFout.veld);
    const locatie = knip(tekst(fd, "locatie"), MAX_LOCATIE);
    const meedoen = fd.get("meedoen") === "ja";
    const prijsVelden = fd.getAll("prijs").map((p) => String(p).trim());
    if (legePlekTussen(prijsVelden)) return fout("Er zit een lege plek tussen de prijzen. Vul hem in of schuif de prijzen zelf op.", "prijs");
    if (fd.get("te_winnen") === "ja" && !metric && !prijsVelden.some(Boolean)) {
      return fout("Vul minstens één prijs in, of zet \"Er valt iets te winnen\" uit.", "prijs");
    }
    const { count } = await db().from("events").select("id", { count: "exact", head: true })
      .eq("type", type).eq("title", titel).eq("starts_at", start.toISOString()).in("status", ["gepland", "actief"]);
    if (count) return fout("Dit event bestaat al: dezelfde naam en starttijd. Kijk bij Events.");
    const event = await schrijf<{ id: string }>(db().from("events").insert({
      type, title: titel, metric, starts_at: start.toISOString(), ends_at: eind.toISOString(),
      status: start <= new Date() ? "actief" : "gepland", bron: "dashboard", created_by: `dashboard:${door}`, aankondiging,
      prijzen: prijzenUitVelden(prijsVelden), ...(await pingVelden(fd)), ...(Object.keys(teksten).length ? { teksten } : {}), ...(doel ? { doel, doel_winnaars: winnaars } : {}),
      ...(locatie ? { locatie } : {}), ...(meedoen ? { meedoen } : {}), ...(herhaal ? { herhaal } : {}),
    }).select("id").single());
    nieuwId = event.id;
    await log(`Event aangemaakt: ${metSoort(type, titel)}${metric ? ` (${metricLabel(metric)})` : ""}`, door);
    return ok(`${titel} staat klaar. De bot kondigt het binnen een minuut aan en zet het in de Discord-agenda.`);
  });
  // Door naar de eventpagina: het formulier blijft niet staan voor een tweede klik. Buiten `beveiligd`: redirect gooit bewust.
  if (resultaat?.ok && nieuwId) redirect(`/events/${nieuwId}?nieuw=1`);
  return resultaat;
}

export async function annuleerEvent(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async (door) => {
    const rijen = await schrijf<{ title: string; type: string }[]>(db().from("events").update({ status: "annuleren" })
      .eq("id", tekst(fd, "id")).in("status", ["gepland", "actief"]).select("title,type"));
    if (!rijen?.length) return fout("Dit event is al afgelopen of geannuleerd.");
    await log(`Event geannuleerd: ${metSoort(rijen[0].type, rijen[0].title)}`, door);
    return ok("Annulering doorgegeven. De bot haalt het event binnen een minuut uit Discord.");
  });
}

// ------------------------------------------------------------------ teksten
export async function slaTekstOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const key = tekst(fd, "key");
  return beveiligd(definitie(key)?.groep === "ai" ? "/ai" : "/teksten", async (door) => {
    const d = definitie(key);
    if (!d) return fout("Onbekende tekst.");
    // AI-opdrachten zijn AI-instellingen: alleen de eigenaar, ook als iemand het formulier zelf nabouwt.
    if (d.groep === "ai" && !(await isEigenaar())) return fout("Alleen de eigenaar mag AI-opdrachten aanpassen.");
    const huidig = await schrijf<{ inhoud: string } | null>(db().from("bot_texts").select("inhoud").eq("key", key).maybeSingle());
    if (fd.get("herstel")) {
      await schrijf(db().from("bot_texts").delete().eq("key", key));
      await log(`Tekst teruggezet naar standaard: ${d.titel}`, door, "info",
        { actie: "tekst.herstel", details: { inhoud: { van: huidig?.inhoud ?? null, naar: null } } });
      return ok(`${d.titel} staat weer op de standaardtekst.`);
    }
    const inhoud = await metEmoji(tekst(fd, "inhoud"));
    if (!inhoud) return fout("De tekst mag niet leeg zijn. Gebruik 'Standaardtekst terugzetten' om te herstellen.");
    if (inhoud.length > maxLengte(key)) return fout(`De tekst mag maximaal ${maxLengte(key)} tekens zijn.`);
    await schrijf(db().from("bot_texts").upsert({ key, inhoud, updated_by: door }));
    await log(`Tekst aangepast: ${d.titel}`, door, "info",
      { actie: "tekst.aanpassen", details: { inhoud: { van: huidig?.inhoud ?? null, naar: inhoud } } });
    return ok(`${d.titel} opgeslagen. De bot gebruikt hem vanaf het volgende bericht.`);
  });
}

// ------------------------------------------------------------------ instellingen
async function zetInstellingen(waarden: Record<string, unknown>) {
  const { weg, zet } = splitsInstellingen(waarden);
  if (weg.length) await schrijf(db().from("bot_settings").delete().in("key", weg));
  if (zet.length) await schrijf(db().from("bot_settings").upsert(zet));
}

/**
 * De instellingenpagina's (Bot en Events) bewaren per onderwerp. Het formulier noemt in `onderdeel`
 * welk onderwerp het is; alleen de sleutels van dat onderwerp worden gelezen en geschreven, dus een
 * veld dat niet in beeld stond wordt nooit leeggemaakt. Van die sleutels gaat alleen naar de database wat staff
 * echt wijzigde (gewijzigd.ts), zodat twee mensen tegelijk elkaars keuzes niet terugzetten. De AI-instellingen gaan via slaAiLimietenOp.
 */
export async function slaInstellingenOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const onderdeel = tekst(fd, "onderdeel");
  return beveiligd("*", async (door) => {
    if (!isOnderdeel(onderdeel)) return fout("Onbekend onderdeel.");
    const { naam, schakelaars = [], kanalen = [], getallen = [], ids = [] } = ONDERDELEN[onderdeel];
    const waarden: Record<string, unknown> = {};

    // Een uitgevinkt vakje stuurt niets mee: elke schakelaar van dit onderwerp krijgt dus een waarde.
    for (const k of schakelaars) {
      const sleutel = k === "test_mode" ? k : `feature_${k}`;
      waarden[sleutel] = fd.get(sleutel) === "on";
    }
    for (const k of kanalen) waarden[`channel_${k}`] = opVeld(`channel_${k}`, () => parseDiscordId(tekst(fd, `channel_${k}`)));
    for (const { sleutel } of ids) waarden[sleutel] = opVeld(sleutel, () => parseDiscordId(tekst(fd, sleutel)));
    for (const g of getallen) waarden[g.sleutel] = opVeld(g.sleutel, () => geheelGetal(fd.get(g.sleutel), g.min, g.max, g.naam));

    if (onderdeel === "algemeen") {
      const prefix = tekst(fd, "bot_prefix");
      const bijnaam = tekst(fd, "bot_bijnaam");
      const prefixFout = controleerPrefix(prefix);
      if (prefixFout) return fout(prefixFout, "bot_prefix");
      const bijnaamFout = controleerBijnaam(bijnaam);
      if (bijnaamFout) return fout(bijnaamFout, "bot_bijnaam");
      Object.assign(waarden, { bot_prefix: prefix, bot_bijnaam: bijnaam || null });
    }

    let extra: Parameters<typeof log>[3];
    let regel = `Instellingen opgeslagen: ${naam}`;
    if (onderdeel === "server") {
      // Wie deze rol heeft mag alle staff-commando's: dat kiest alleen een admin.
      const toegang = await huidigeToegang();
      if (toegang.soort !== "toegang" || toegang.rol !== "admin") return fout("Alleen een admin kan de staff-rol kiezen.");
      const rol = tekst(fd, "rol");
      if (rol && !/^\d{15,21}$/.test(rol)) return fout("Kies een rol uit de lijst.", "rol");
      const rolNaam = rol ? (await serverRollen()).find((r) => r.id === rol)?.naam : undefined;
      if (rol && (!rolNaam || rolNaam === "@everyone")) return fout("Kies een rol uit de lijst.", "rol");
      waarden.event_staff_vanaf_rol = rol || null;
      regel = `Staff-rol: ${rol ? `${rolNaam ?? rol} en hoger` : "standaard (Captain en hoger)"}`;
      extra = { actie: "instellingen.staffrol", details: { event_staff_vanaf_rol: { naar: rol || null } } };
    }
    const gewijzigd = gewijzigdeVelden(fd);
    if (gewijzigd?.has("rol")) gewijzigd.add("event_staff_vanaf_rol");
    const zet = alleenGewijzigd(waarden, gewijzigd);
    if (!Object.keys(zet).length) return ok("Er was niets veranderd.");
    if (zet.landing_rol_akkoord || zet.landing_rol_vrienden) {
      const straks = { ...(await instellingen()), ...zet };
      if (straks.landing_rol_akkoord === straks.landing_rol_vrienden) {
        return fout("Kies hier een andere rol dan bij Rol na accepteren.", "landing_rol_vrienden");
      }
    }

    if (zet.test_mode === false && fd.get("bevestigd") !== "ja") {
      const huidig = await instellingen();
      if (huidig.test_mode !== false) {
        const regels = liveOverzicht(huidig, await serverKanalen());
        return { ok: false, toch: "Ja, zet live", bericht: ["Testmodus uit? Dit gaat dan meteen naar de echte kanalen en leden, en de bot zet Discord-rollen om:",
          ...regels.map((r) => `• ${r}`), "Klopt een kanaal niet, pas dat dan eerst aan bij Kanalen."].join("\n") };
      }
    }

    const aanUit = schakelaars.map((k) => (k === "test_mode" ? k : `feature_${k}`)).filter((k) => k in zet)
      .map((k) => `${k.replace("feature_", "")} ${zet[k] ? "aan" : "uit"}`).join(", ");
    const ingevuld = [
      ...getallen.filter((g) => g.sleutel in zet).map((g) => `${g.naam.toLowerCase()} ${zet[g.sleutel]}`),
      ...("bot_prefix" in zet ? [`prefix '${zet.bot_prefix}'`] : []),
      ...("bot_bijnaam" in zet ? [`bijnaam '${zet.bot_bijnaam ?? "geen"}'`] : []),
    ];
    const erbij = [aanUit, ...ingevuld].filter(Boolean).join(", ");
    if (erbij) regel += ` (${erbij})`;

    await zetInstellingen(zet);
    await log(regel, door, "info", extra);
    return ok("Bewaard. De bot neemt het binnen een halve minuut over.");
  });
}

/** Alleen de eigenaar (vereisEigenaar): AI aan/uit en de limieten voor Gemini. */
export async function slaAiLimietenOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/ai", async (door) => {
    const waarden = {
      [`feature_${AI_FEATURE}`]: fd.get(`feature_${AI_FEATURE}`) === "on",
      ai_max_per_dag: opVeld("ai_max_per_dag", () => geheelGetal(fd.get("ai_max_per_dag"), 0, 100_000, "AI-aanroepen per dag")),
      ai_max_per_minuut: opVeld("ai_max_per_minuut", () => geheelGetal(fd.get("ai_max_per_minuut"), 0, 1000, "AI-aanroepen per minuut")),
      bingo_max_per_dag: opVeld("bingo_max_per_dag", () => geheelGetal(fd.get("bingo_max_per_dag"), 0, 1000, "Bingo-screenshots per lid")),
    };
    const zet = alleenGewijzigd(waarden, gewijzigdeVelden(fd));
    if (!Object.keys(zet).length) return ok("Er was niets veranderd.");
    await zetInstellingen(zet);
    const namen: Record<string, string> = {
      ai_max_per_dag: "per dag", ai_max_per_minuut: "per minuut", bingo_max_per_dag: "bingo-screenshots per lid per dag",
    };
    const regels = Object.entries(zet).map(([k, v]) => (k in namen ? `${v} ${namen[k]}` : `AI ${v ? "aan" : "uit"}`));
    await log(`AI-instellingen opgeslagen: ${regels.join(", ")}`, door);
    return ok("AI-instellingen opgeslagen. De bot past ze direct toe.");
  }, vereisEigenaar);
}

/** In welke Discord-server de bot werkt (alleen admins). De bot neemt het binnen een halve minuut over. */
export async function slaServerOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/instellingen", async (door) => {
    const servers = (await botStatus())?.servers ?? [];
    const server = opVeld("actieve_server", () => controleerServer(tekst(fd, "actieve_server"), servers));
    await zetInstellingen({ actieve_server: server.id });
    await log(`Bot werkt voortaan in server ${server.naam}`, door, "info",
      { actie: "instellingen.server", details: { actieve_server: { naar: server.id } } });
    return ok(`Opgeslagen. De bot werkt binnen een halve minuut in ${server.naam}. Kies daarna de kanalen opnieuw.`);
  }, async () => (await vereisAdmin()).naam);
}

/** De hele rank-ladder in één keer; alleen ranks die echt veranderen worden geschreven. */
export async function slaLadderOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/rank-ladder", async (door) => {
    const tiers = await rankTiers();
    const gewijzigd = gewijzigdeVelden(fd);
    const uitkomst = leesLadder(tiers,
      (veld) => (fd.has(veld) && gewijzigd?.has(veld) !== false ? String(fd.get(veld)) : null), parseDiscordId);
    if ("fout" in uitkomst) return fout(uitkomst.fout.bericht, uitkomst.fout.veld);
    if (!uitkomst.wijzigingen.length) return ok("Er was niets veranderd.");
    // De bot deelt deze rollen uit: welke rol bij een rank hoort, kiest alleen een admin.
    const rolAnders = uitkomst.wijzigingen.some((w) => "discord_role_id" in w
      && w.discord_role_id !== tiers.find((t) => t.name === w.naam)?.discord_role_id);
    if (rolAnders) {
      const toegang = await huidigeToegang();
      if (toegang.soort !== "toegang" || toegang.rol !== "admin") return fout("Alleen een admin kan een Discord-rol kiezen.");
    }
    for (const { naam, ...velden } of uitkomst.wijzigingen) {
      await schrijf(db().from("rank_tiers").update(velden).eq("name", naam));
    }
    const namen = uitkomst.wijzigingen.map((w) => w.naam);
    await log(`Rank-ladder aangepast: ${namen.join(", ")}`, door);
    return ok(`Opgeslagen: ${namen.join(", ")}.`);
  });
}

// ------------------------------------------------------------------ leden
const LID_VELDEN = { current_rank: "rank", joined_clan_at: "join-datum", manual_override: "rank vast", niveau_override: "niveau" };

export async function werkLidBij(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const id = tekst(fd, "id");
    const huidig = await schrijf<LidVelden | null>(
      db().from("members").select("current_rank,joined_clan_at,manual_override,niveau_override").eq("id", id).maybeSingle());
    if (!huidig) return fout("Lid niet gevonden.");
    // Van elk veld stuurt de kaart mee wat staff zag; alleen echte wijzigingen worden geschreven.
    const gezien = {} as LidFormulier;
    const ingevuld: Partial<LidFormulier> = {};
    for (const k of Object.keys(alsFormulier(huidig)) as (keyof LidVelden)[]) {
      gezien[k] = tekst(fd, `${k}_was`);
      // Een uitgevinkt vakje stuurt niets mee; een ander ontbrekend veld stond niet op de kaart.
      if (fd.has(k) || (k === "manual_override" && fd.has(`${k}_was`))) ingevuld[k] = tekst(fd, k);
    }
    const uitkomst = lidWijziging(gezien, ingevuld, huidig);
    if ("conflict" in uitkomst) return fout("Dit lid is intussen gewijzigd. Laad de pagina opnieuw en pas het dan aan.");
    const { wijziging } = uitkomst;
    const nieuw = { ...huidig, ...wijziging };
    const { joined_clan_at: joined, current_rank: rank, manual_override: vastzetten, niveau_override: niveau } = nieuw;
    if (wijziging.joined_clan_at && (!/^\d{4}-\d{2}-\d{2}$/.test(wijziging.joined_clan_at) || wijziging.joined_clan_at > vandaagLokaal())) {
      return fout("Ongeldige join-datum.", "joined_clan_at");
    }
    if (wijziging.niveau_override && !["beginner", "midgame", "endgame"].includes(wijziging.niveau_override)) {
      return fout("Kies een geldig niveau.", "niveau_override");
    }
    const nieuweRank = wijziging.current_rank !== undefined;
    let blijftLager = false;
    if (Object.keys(wijziging).length) {
      await schrijf(db().from("members").update({
        ...wijziging,
        // Zelf ingevuld: niet langer "geschat".
        ...("joined_clan_at" in wijziging ? { source: "bot" } : {}),
        ...(nieuweRank ? { skip_auto_rank_until_eligible: false } : {}),
      }).eq("id", id));
    }
    if (nieuweRank && rank) {
      const historie = await schrijf<{ id: number }>(db().from("rank_history").insert({
        member_id: id, from_rank: huidig.current_rank, to_rank: rank, source: `staff:dashboard:${door}`,
      }).select("id").single());
      // Geen DM gewenst: leg dat vast (zelfde sleutel als stil_sleutel in dm_engine). De bot wacht
      // een minuut voordat hij een rank-DM stuurt, dus dit is altijd op tijd.
      if (fd.get("rank_dm") !== "on") {
        await schrijf(db().from("announcements_log").insert({
          kind: "dm", dedupe_key: `dm:stil:${historie.id}`, member_id: id, posted: false,
        }));
      }
      const tiers = await rankTiers();
      const volgorde = (naam: string | null) => tiers.find((t) => t.name === naam)?.sort_order;
      const [oud, hoger] = [volgorde(huidig.current_rank), volgorde(rank)];
      if (oud !== undefined && hoger !== undefined && hoger < oud) {
        const dagen = joined ? dagenTussen(joined.slice(0, 10), vandaagLokaal()) : null;
        blijftLager = await ruimNaVerlaging(id, tiers, rank, dagen) && !vastzetten;
      }
      // De bot zet binnen een minuut ook de Discord-rol om.
      await schrijf(db().from("bot_opdrachten").insert({
        soort: "rol_sync", aangevraagd_door: door, payload: { member_id: id, van: huidig.current_rank },
      }));
    }
    const veranderd = wijzigingen(huidig, { current_rank: rank, joined_clan_at: joined, manual_override: vastzetten, niveau_override: niveau });
    await log(`Lid ${tekst(fd, "rsn") || id} bijgewerkt: ${wijzigingTekst(veranderd, LID_VELDEN) || "niets veranderd"}`, door, "info",
      { actie: "lid.bijwerken", details: { member_id: id, ...veranderd } });
    return ok(nieuweRank
      ? `Lid opgeslagen. De bot zet de Discord-rol binnen een minuut om; ${blijftLager
        ? "pas de rank ook binnen een dag in-game aan, anders zet de bot de rank uit Wise Old Man terug. De dagen zijn genoeg voor een hogere rank, maar de bot zet die niet vanzelf terug."
        : vastzetten ? "ken de rank ook in-game toe." : "ken de rank ook binnen een dag in-game toe, anders zet de bot de rank uit Wise Old Man terug."}`
      : "Lid opgeslagen.");
  });
}

/** Discord-koppeling van een lid weghalen (bv. verkeerd gekoppeld). Het lid kan daarna opnieuw /koppel doen. */
export async function ontkoppelLid(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const id = tekst(fd, "id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fout("Lid niet gevonden.");
    const lid = await schrijf<{ status: string; discord_id: string | null; discord_name: string | null } | null>(
      db().from("members").select("status,discord_id,discord_name").eq("id", id).maybeSingle());
    if (!lid?.discord_id) return fout("Dit lid was al niet gekoppeld.");
    // Een vertrokken lid blijft vertrokken; alleen een actief lid moet zich opnieuw koppelen.
    const velden = { discord_id: null, discord_name: null, ...(lid.status === "actief" ? { status: "koppeling_nodig" } : {}) };
    // De rank-rol hoort bij de RSN, dus die haalt de bot er ook af. Eerst klaarzetten: mislukt het
    // ontkoppelen hierna, dan geeft de bot de rol vanzelf terug.
    await schrijf(db().from("bot_opdrachten").insert({
      soort: "rol_sync", aangevraagd_door: door, payload: { member_id: id, ontkoppeld: lid.discord_id },
    }));
    const rijen = await schrijf<unknown[]>(db().from("members").update(velden).eq("id", id)
      .eq("discord_id", lid.discord_id).select("id"));
    if (!rijen?.length) return fout("Dit lid is net gewijzigd. Laad de pagina opnieuw.");
    await log(`Lid ${tekst(fd, "rsn") || id} ontkoppeld van Discord (${lid.discord_name ?? "onbekend"})`, door, "info",
      { actie: "lid.ontkoppelen", details: { member_id: id } });
    return ok("Ontkoppeld. De bot haalt de rank-rol er binnen een paar minuten af. Opnieuw koppelen kan met /koppel.");
  });
}

// ------------------------------------------------------------------ taken
const OPDRACHTEN = ["wom_sync", "rankcheck", "commands_sync", "test_bericht", "server_lijsten"];

export async function startOpdracht(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  // Taken starten kan vanaf Overzicht en Verbindingen: ververs het hele dashboard.
  return beveiligd("*", async (door) => {
    const soort = tekst(fd, "soort");
    if (!OPDRACHTEN.includes(soort)) return fout("Onbekende opdracht.");
    const { count } = await db().from("bot_opdrachten").select("id", { count: "exact", head: true })
      .eq("soort", soort).in("status", ["wachtend", "bezig"]);
    if (count) return fout("Deze taak staat al in de wachtrij.");
    await schrijf(db().from("bot_opdrachten").insert({ soort, aangevraagd_door: door }));
    return ok("Taak klaargezet. De bot pakt hem binnen 30 seconden op.");
  });
}
