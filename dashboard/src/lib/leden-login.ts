import "server-only";

import type { Opslag } from "@/lib/domein/leden-login";
import { magNog } from "@/lib/domein/leden-login";
import { magLoggen } from "@/lib/domein/logboek";
import { db } from "@/lib/supabase/admin";

// Instellingen en opslag voor /api/leden. Alles is een vaste waarde of omgevingsvariabele:
// niets komt uit de Host-kop of een parameter, dus doorsturen kan alleen naar onze eigen adressen.

/** Null zolang de variabelen ontbreken: dan staat de ledenlogin uit. */
export function ledenInstellingen() {
  const clientId = process.env.LEDEN_DISCORD_CLIENT_ID?.trim();
  const clientSecret = process.env.LEDEN_DISCORD_CLIENT_SECRET?.trim();
  const siteGeheim = process.env.LEDEN_SITE_GEHEIM?.trim() ?? "";
  if (!clientId || !clientSecret || siteGeheim.length < 32) return null;
  const site = (process.env.LEDEN_SITE_URL?.trim() || "https://www.vriendenvv.nl").replace(/\/+$/, "");
  return {
    clientId,
    clientSecret,
    siteGeheim,
    siteCallback: `${site}/leden/callback`,
    siteLeden: `${site}/leden`,
    redirectUri: process.env.LEDEN_REDIRECT_URI?.trim() || "https://vvv-dashboard-zeta.vercel.app/api/leden/callback",
    serverId: process.env.LEDEN_SERVER_ID?.trim() || "1074589106308399184",
  };
}
export type LedenInstellingen = NonNullable<ReturnType<typeof ledenInstellingen>>;

function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(`Database: ${error.message}`);
  return data;
}

export const opslag: Opslag = {
  async stand() {
    const rij = check(await db().from("leden_toegang_stand").select("guild_id,bijgewerkt_op").eq("id", 1).maybeSingle());
    return rij ? { guildId: rij.guild_id, bijgewerktOp: rij.bijgewerkt_op } : null;
  },
  async magErin(discordId) {
    return !!check(await db().from("leden_toegang").select("discord_id").eq("discord_id", discordId).maybeSingle());
  },
  async gebruikState(sleutel, verlooptOp) {
    const { error } = await db().from("leden_inlog").insert({ hash: sleutel, soort: "state", verloopt_op: verlooptOp.toISOString() });
    if (error?.code === "23505") return false;
    if (error) throw new Error(`Database: ${error.message}`);
    return true;
  },
  async bewaarCode(sleutel, discordId, challenge, verlooptOp) {
    check(await db().from("leden_inlog").insert(
      { hash: sleutel, soort: "code", discord_id: discordId, challenge, verloopt_op: verlooptOp.toISOString() }));
  },
  async neemCode(sleutel) {
    const rij = check(await db().from("leden_inlog").delete().eq("hash", sleutel).eq("soort", "code")
      .select("discord_id,challenge,verloopt_op").maybeSingle());
    return rij ? { discordId: rij.discord_id, challenge: rij.challenge, verlooptOp: rij.verloopt_op } : null;
  },
  async bewaarSessie(sleutel, discordId, verlooptOp) {
    check(await db().from("leden_sessies").insert({ hash: sleutel, discord_id: discordId, verloopt_op: verlooptOp.toISOString() }));
  },
  async sessie(sleutel) {
    const rij = check(await db().from("leden_sessies").select("discord_id,verloopt_op").eq("hash", sleutel).maybeSingle());
    return rij ? { discordId: rij.discord_id, verlooptOp: rij.verloopt_op } : null;
  },
  async wisSessie(sleutel) {
    check(await db().from("leden_sessies").delete().eq("hash", sleutel));
  },
};

const pogingen = new Map<string, number[]>();
/** Vercel zet x-forwarded-for zelf; een bezoeker kan het niet vervalsen. */
export function binnenDeRem(request: Request): boolean {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "onbekend";
  return magNog(pogingen, ip, Date.now());
}

const gelogd = new Map<string, number>();
/**
 * Elke stap van het inloggen, zodat te zien is waar het stopt. In de Vercel-logs en (geremd) in het
 * logboek; alleen vaste teksten, nooit codes, tokens of Discord-gegevens. Mag het inloggen niet breken.
 */
export async function ledenLog(bericht: string, niveau: "info" | "waarschuwing" = "waarschuwing"): Promise<void> {
  console.warn(bericht);
  if (!magLoggen(gelogd, bericht, Date.now())) return;
  try {
    await db().from("bot_log").insert({ bericht, niveau, bron: "dashboard", actie: "leden.login", door: null });
  } catch {
    // Het logboek is bijzaak.
  }
}
