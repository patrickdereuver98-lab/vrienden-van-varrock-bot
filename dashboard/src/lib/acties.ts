"use server";

import { beveiligd, fout, log, ok, opVeld, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { isEigenaar, vereisEigenaar } from "@/lib/auth";
import { botStatus, rankTiers, serverRollen } from "@/lib/data";
import { metSoort, parsePrijzen, valideerEvent } from "@/lib/domein/events";
import {
  AI_FEATURE, FEATURES, KANALEN, controleerBijnaam, controleerPrefix, geheelGetal, parseDiscordId,
} from "@/lib/domein/instellingen";
import { wijzigingTekst, wijzigingen } from "@/lib/domein/logboek";
import { metricLabel } from "@/lib/domein/osrs";
import { leesLadder } from "@/lib/domein/ranks";
import { definitie, maxLengte } from "@/lib/domein/teksten";
import { lokaalNaarUtc } from "@/lib/domein/tijd";
import { controleerServer } from "@/lib/domein/uitnodiging";
import { vereisAdmin } from "@/lib/auth";
import { metEmoji } from "@/lib/emoji-tekst";
import { db } from "@/lib/supabase/admin";

// Alle schrijfacties voor de bot. Elke actie controleert eerst de toegang
// (beveiligd → vereisBeheerder), valideert de invoer en schrijft een regel in het logboek.

// ------------------------------------------------------------------ events
export async function maakEvent(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/events", async (door) => {
    const type = tekst(fd, "type");
    const titel = tekst(fd, "titel");
    const metric = tekst(fd, "metric");
    const start = lokaalNaarUtc(tekst(fd, "start"));
    const eind = lokaalNaarUtc(tekst(fd, "eind"));
    const probleem = valideerEvent(type, titel, metric, start, eind);
    if (probleem) return fout(probleem);
    await schrijf(db().from("events").insert({
      type, title: titel, metric, starts_at: start.toISOString(), ends_at: eind.toISOString(),
      status: start <= new Date() ? "actief" : "gepland", bron: "dashboard", created_by: `dashboard:${door}`,
      prijzen: parsePrijzen(tekst(fd, "prijzen")),
    }));
    await log(`Event aangemaakt: ${metSoort(type, titel)}${metric ? ` (${metricLabel(metric)})` : ""}`, door);
    return ok(`${titel} staat klaar. De bot kondigt het binnen een minuut aan en zet het in de Discord-agenda.`);
  });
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
    if (fd.get("herstel")) {
      await schrijf(db().from("bot_texts").delete().eq("key", key));
      await log(`Tekst teruggezet naar standaard: ${d.titel}`, door);
      return ok(`${d.titel} staat weer op de standaardtekst.`);
    }
    const inhoud = await metEmoji(tekst(fd, "inhoud"));
    if (!inhoud) return fout("De tekst mag niet leeg zijn. Gebruik 'Standaardtekst terugzetten' om te herstellen.");
    if (inhoud.length > maxLengte(key)) return fout(`De tekst mag maximaal ${maxLengte(key)} tekens zijn.`);
    await schrijf(db().from("bot_texts").upsert({ key, inhoud, updated_by: door }));
    await log(`Tekst aangepast: ${d.titel}`, door);
    return ok(`${d.titel} opgeslagen. De bot gebruikt hem vanaf het volgende bericht.`);
  });
}

// ------------------------------------------------------------------ instellingen
async function zetInstellingen(waarden: Record<string, unknown>) {
  await schrijf(db().from("bot_settings").upsert(Object.entries(waarden).map(([key, value]) => ({ key, value }))));
}

/**
 * Schakelaars staan verspreid over Instellingen en Events. Elk formulier noemt in `functie`
 * welke schakelaars erin staan; alleen die worden opgeslagen (een uitgevinkt vakje stuurt niets mee).
 * De AI-schakelaar hoort bij de AI-instellingen en gaat via slaAiLimietenOp.
 */
export async function slaFunctiesOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const pad = tekst(fd, "pad") === "/events/instellingen" ? "/events/instellingen" : "/instellingen";
  return beveiligd(pad, async (door) => {
    const gekozen = fd.getAll("functie").map(String);
    const geldig = gekozen.filter((k) => k === "test_mode" || (k in FEATURES && k !== AI_FEATURE));
    if (!geldig.length || geldig.length !== gekozen.length) return fout("Onbekende functie.");
    const waarden: Record<string, boolean> = {};
    for (const k of geldig) waarden[k === "test_mode" ? k : `feature_${k}`] = fd.get(k === "test_mode" ? k : `feature_${k}`) === "on";
    await zetInstellingen(waarden);
    const tekstje = Object.entries(waarden).map(([k, v]) => `${k.replace(/^feature_/, "")} ${v ? "aan" : "uit"}`).join(", ");
    await log(`Functies opgeslagen: ${tekstje}`, door);
    return ok("Functies opgeslagen. De bot past ze direct toe.");
  });
}

export async function slaKanalenOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/instellingen", async (door) => {
    const waarden: Record<string, unknown> = {};
    for (const k of Object.keys(KANALEN)) waarden[`channel_${k}`] = opVeld(`channel_${k}`, () => parseDiscordId(tekst(fd, `channel_${k}`)));
    waarden.reminder_minutes = opVeld("reminder_minutes", () => geheelGetal(fd.get("reminder_minutes"), 5, 1440, "Herinnering"));
    waarden.sync_interval_minutes = opVeld("sync_interval_minutes", () => geheelGetal(fd.get("sync_interval_minutes"), 15, 1440, "WOM-sync"));
    waarden.rank_check_interval_minutes = opVeld("rank_check_interval_minutes", () => geheelGetal(fd.get("rank_check_interval_minutes"), 30, 10080, "Rank-check"));
    waarden.wom_group_id = opVeld("wom_group_id", () => geheelGetal(fd.get("wom_group_id"), 1, 10_000_000, "WOM-groep"));
    await zetInstellingen(waarden);
    await log("Kanalen en tijden opgeslagen", door);
    return ok("Kanalen en tijden opgeslagen.");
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
    await zetInstellingen(waarden);
    await log(`AI-instellingen opgeslagen: AI ${waarden[`feature_${AI_FEATURE}`] ? "aan" : "uit"}, `
      + `${waarden.ai_max_per_dag}/dag, ${waarden.ai_max_per_minuut}/min, bingo ${waarden.bingo_max_per_dag} per lid per dag`, door);
    return ok("AI-instellingen opgeslagen. De bot past ze direct toe.");
  }, vereisEigenaar);
}

export async function slaBotIdentiteitOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/instellingen", async (door) => {
    const prefix = tekst(fd, "bot_prefix");
    const bijnaam = tekst(fd, "bot_bijnaam");
    const prefixFout = controleerPrefix(prefix);
    if (prefixFout) return fout(prefixFout, "bot_prefix");
    const bijnaamFout = controleerBijnaam(bijnaam);
    if (bijnaamFout) return fout(bijnaamFout, "bot_bijnaam");
    await zetInstellingen({ bot_prefix: prefix, bot_bijnaam: bijnaam || null });
    await log(`Prefix '${prefix}' en bijnaam '${bijnaam || "—"}' opgeslagen`, door);
    return ok("Opgeslagen. De bot neemt het binnen een halve minuut over.");
  });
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

/** Vanaf welke Discord-rol iemand staff is: staff-commando's in Discord en ✅/❌ onder drop-screenshots. */
export async function slaStaffRolOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/instellingen", async (door) => {
    const rol = tekst(fd, "rol");
    if (rol && !/^\d{15,21}$/.test(rol)) return fout("Kies een rol uit de lijst.", "rol");
    const naam = rol ? (await serverRollen()).find((r) => r.id === rol)?.naam : undefined;
    if (rol && (!naam || naam === "@everyone")) return fout("Kies een rol uit de lijst.", "rol");
    await zetInstellingen({ event_staff_vanaf_rol: rol || null });
    await log(`Staff-rol: ${rol ? `${naam ?? rol} en hoger` : "standaard (Captain en hoger)"}`, door, "info",
      { actie: "instellingen.staffrol", details: { event_staff_vanaf_rol: { naar: rol || null } } });
    return ok("Opgeslagen. De bot gebruikt dit meteen.");
  });
}

/** De hele rank-ladder in één keer; alleen ranks die echt veranderen worden geschreven. */
export async function slaLadderOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/instellingen", async (door) => {
    const tiers = await rankTiers();
    const uitkomst = leesLadder(tiers, (veld) => (fd.has(veld) ? String(fd.get(veld)) : null), parseDiscordId);
    if ("fout" in uitkomst) return fout(uitkomst.fout.bericht, uitkomst.fout.veld);
    if (!uitkomst.wijzigingen.length) return ok("Er was niets veranderd.");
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
    const huidig = await schrijf<{ current_rank: string | null; joined_clan_at: string | null;
      manual_override: boolean; niveau_override: string | null } | null>(
      db().from("members").select("current_rank,joined_clan_at,manual_override,niveau_override").eq("id", id).maybeSingle());
    if (!huidig) return fout("Lid niet gevonden.");
    const joined = tekst(fd, "joined_clan_at") || null;
    if (joined && (!/^\d{4}-\d{2}-\d{2}$/.test(joined) || joined > new Date().toISOString().slice(0, 10))) {
      return fout("Ongeldige join-datum.");
    }
    const rank = tekst(fd, "current_rank");
    const vastzetten = fd.get("manual_override") === "on";
    const niveau = tekst(fd, "niveau_override");
    if (niveau && !["beginner", "midgame", "endgame"].includes(niveau)) return fout("Kies een geldig niveau.", "niveau_override");
    await schrijf(db().from("members").update({
      joined_clan_at: joined, current_rank: rank, manual_override: vastzetten,
      ...(fd.has("niveau_override") ? { niveau_override: niveau || null } : {}),
      ...(rank !== huidig.current_rank ? { skip_auto_rank_until_eligible: false } : {}),
    }).eq("id", id));
    if (rank !== huidig.current_rank) {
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
      // De bot zet binnen een minuut ook de Discord-rol om.
      await schrijf(db().from("bot_opdrachten").insert({
        soort: "rol_sync", aangevraagd_door: door, payload: { member_id: id, van: huidig.current_rank },
      }));
    }
    const veranderd = wijzigingen(huidig, {
      current_rank: rank, joined_clan_at: joined, manual_override: vastzetten,
      ...(fd.has("niveau_override") ? { niveau_override: niveau || null } : {}),
    });
    await log(`Lid ${tekst(fd, "rsn") || id} bijgewerkt: ${wijzigingTekst(veranderd, LID_VELDEN) || "niets veranderd"}`, door, "info",
      { actie: "lid.bijwerken", details: { member_id: id, ...veranderd } });
    return ok(rank !== huidig.current_rank
      ? "Lid opgeslagen. De bot zet de Discord-rol binnen een minuut om; ken de rank ook in-game toe."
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
    const rijen = await schrijf<unknown[]>(db().from("members").update(velden).eq("id", id)
      .eq("discord_id", lid.discord_id).select("id"));
    if (!rijen?.length) return fout("Dit lid is net gewijzigd. Laad de pagina opnieuw.");
    await log(`Lid ${tekst(fd, "rsn") || id} ontkoppeld van Discord (${lid.discord_name ?? "onbekend"})`, door, "info",
      { actie: "lid.ontkoppelen", details: { member_id: id } });
    return ok("Ontkoppeld. Het lid kan zich opnieuw koppelen met /koppel.");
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
