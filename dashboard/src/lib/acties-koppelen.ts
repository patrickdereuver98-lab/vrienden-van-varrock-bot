"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import * as data from "@/lib/data";
import { rsnProbleem, vrijeDiscord, zoekDiscord, zoektKoppeling, type DiscordLid } from "@/lib/domein/koppelen";
import { normaliseerRsn } from "@/lib/domein/osrs";
import { db } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f-]{36}$/i;
const MAX_TEGELIJK = 200;

/** Koppelt alleen als het lid nog vrij is; de database weigert een Discord-account dat al van een ander is. */
async function zetKoppeling(lid: data.Lid, discord: DiscordLid, door: string): Promise<boolean> {
  const { data: rijen, error } = await db().from("members")
    .update({ discord_id: discord.discord_id, discord_name: discord.weergavenaam, status: "actief" })
    .eq("id", lid.id).is("discord_id", null).neq("status", "verlaten").select("id");
  if (error?.code === "23505") return false;
  if (error) throw new Error(`Opslaan mislukt: ${error.message}`);
  if (!rijen?.length) return false;
  await log(`${lid.rsn} gekoppeld aan Discord (${discord.weergavenaam})`, door, "info",
    { actie: "lid.koppelen", details: { member_id: lid.id, discord_id: discord.discord_id } });
  return true;
}

/** De bot geeft gekoppelde leden hun rank-rol. Lukt het klaarzetten niet, dan blijft de koppeling gewoon staan. */
async function vraagRollen(ids: string[], door: string) {
  const { error } = await db().from("bot_opdrachten").insert(ids.map((id) => (
    { soort: "rol_sync", aangevraagd_door: door, payload: { member_id: id, na_koppelen: true } })));
  if (error) console.error("Rol-sync na koppelen niet klaargezet:", error.message);
}

/** Eén of meer suggesties bevestigen; elk paar is "member_id:discord_id" zoals het op het scherm stond. */
export async function bevestigKoppelingen(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const paren = [...new Set(fd.getAll("paar").map(String))].slice(0, MAX_TEGELIJK);
    if (!paren.length) return fout("Geen suggestie gekozen.");
    const [leden, discord] = await Promise.all([data.leden(), data.discordLeden()]);
    if (!discord) return fout("De database is nog niet bijgewerkt voor suggesties.");
    const gekoppeld: string[] = [];
    let naam = "";
    for (const paar of paren) {
      const [id, discordId] = paar.split(":");
      const lid = leden.find((l) => l.id === id && zoektKoppeling(l));
      const wie = discord.find((d) => d.discord_id === discordId);
      if (lid && wie && await zetKoppeling(lid, wie, door)) {
        gekoppeld.push(lid.id);
        naam = `${lid.rsn} is gekoppeld aan ${wie.weergavenaam}.`;
      }
    }
    const gelukt = gekoppeld.length;
    if (gelukt) await vraagRollen(gekoppeld, door);
    if (!gelukt) return fout("Niet gekoppeld: het lid of de Discord-naam is net al gekoppeld. Laad de pagina opnieuw.");
    const over = paren.length - gelukt;
    return ok(gelukt === 1 && !over ? naam : `${gelukt} leden gekoppeld.${over ? ` ${over} overgeslagen (net al gekoppeld).` : ""}`);
  });
}

/** "Klopt niet": deze combinatie komt niet meer terug, ook niet in Discord. */
export async function wijsSuggestieAf(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const [id, discordId] = tekst(fd, "paar").split(":");
    if (!UUID.test(id) || !discordId) return fout("Suggestie niet gevonden.");
    const rijen = await schrijf<unknown[]>(db().from("koppel_voorstellen")
      .update({ afgewezen_op: new Date().toISOString(), afgewezen_door: door })
      .eq("member_id", id).eq("discord_id", discordId).select("member_id"));
    if (!rijen?.length) return fout("Deze suggestie bestaat niet meer.");
    await log(`Koppelsuggestie voor ${tekst(fd, "rsn") || id} afgewezen`, door, "info",
      { actie: "lid.koppelsuggestie", details: { member_id: id, discord_id: discordId } });
    return ok("Weggehaald.");
  });
}

/** Zelf koppelen: iemand uit Discord en een RSN. Zit de RSN nog niet in de clan, dan onthoudt de bot hem. */
export async function koppelZelf(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const [leden, discord] = await Promise.all([data.leden(), data.discordLeden()]);
    if (!discord) return fout("De database is nog niet bijgewerkt voor suggesties.");
    const wie = zoekDiscord(tekst(fd, "discord"), discord);
    if (!wie) return fout("Kies iemand uit de lijst, of typ de gebruikersnaam.", "discord");
    if (!vrijeDiscord([wie], leden).length) {
      const van = leden.find((l) => l.discord_id === wie.discord_id)?.rsn;
      return fout(`${wie.weergavenaam} is al gekoppeld${van ? ` aan ${van}` : ""}.`, "discord");
    }
    const rsn = tekst(fd, "rsn").replace(/\s+/g, " ");
    const norm = normaliseerRsn(rsn);
    if (!norm) return fout("Vul een RSN in.", "rsn");
    const account = await schrijf<{ member_id: string } | null>(
      db().from("member_accounts").select("member_id").eq("rsn_normalized", norm).maybeSingle());
    const lid = account && leden.find((l) => l.id === account.member_id);
    // Een oud-lid telt als "nog niet in de clan": de bot koppelt als die terugkomt.
    if (lid && lid.status !== "verlaten") {
      if (lid.discord_id) return fout(`${rsn} is al gekoppeld aan ${lid.discord_name ?? "iemand anders"}.`, "rsn");
      if (!await zetKoppeling(lid, wie, door)) return fout("Dit lid is net gewijzigd. Laad de pagina opnieuw.");
      await vraagRollen([lid.id], door);
      return ok(`${lid.rsn} is gekoppeld aan ${wie.weergavenaam}.`);
    }
    const probleem = rsnProbleem(rsn);
    if (probleem) return fout(probleem, "rsn");
    const { error } = await db().from("koppel_vooraf")
      .upsert({ discord_id: wie.discord_id, rsn, rsn_normalized: norm, door }, { onConflict: "discord_id" });
    if (error?.code === "23505") return fout(`${rsn} staat al klaar voor iemand anders.`, "rsn");
    if (error) throw new Error(`Opslaan mislukt: ${error.message}`);
    await log(`RSN ${rsn} vast ingevuld bij ${wie.weergavenaam}`, door, "info",
      { actie: "lid.koppelen", details: { discord_id: wie.discord_id } });
    return ok(`${rsn} zit nu niet in de clan. De bot koppelt ${wie.weergavenaam} zodra die RSN erbij komt.`);
  });
}

export async function verwijderVooraf(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const id = tekst(fd, "discord_id");
    const rijen = await schrijf<{ rsn: string }[]>(db().from("koppel_vooraf").delete().eq("discord_id", id).select("rsn"));
    if (!rijen?.length) return fout("Dit was al weg.");
    await log(`Vast ingevulde RSN ${rijen[0].rsn} weggehaald`, door, "info", { actie: "lid.koppelen" });
    return ok("Weggehaald.");
  });
}
