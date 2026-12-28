"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { instellingen } from "@/lib/data";
import { vereisEigenaar } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f-]{36}$/i;
const MAX_TEGELIJK = 1000;
/** De ID's gaan mee in het adres van het verzoek, en dat mag niet te lang worden. */
const PER_VERZOEK = 100;
const MAX_DMS = 50;

/** Notitie van staff op de ledenkaart; alleen zichtbaar in het dashboard. */
export async function werkNotitie(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const id = tekst(fd, "id");
    if (!UUID.test(id)) return fout("Lid niet gevonden.");
    const notitie = String(fd.get("notes") ?? "").replace(/\r\n/g, "\n").trim();
    if (notitie.length > 2000) return fout("Maximaal 2000 tekens.", "notes");
    const rijen = await schrijf<unknown[]>(db().from("members").update({ notes: notitie || null }).eq("id", id).select("id"));
    if (!rijen?.length) return fout("Lid niet gevonden.");
    await log(`Notitie bij ${tekst(fd, "rsn") || id} bijgewerkt`, door, "info", { actie: "lid.notitie", details: { member_id: id } });
    return ok("Notitie opgeslagen.");
  });
}

/** DM's klaarzetten voor de bot. `{naam}` wordt per lid de RSN. */
async function zetDms(ids: string[], bericht: string, door: string): Promise<ActieResultaat> {
  if (!bericht) return fout("Typ eerst een bericht.", "dm");
  if (bericht.length > 1800) return fout("Maximaal 1800 tekens.", "dm");
  if (ids.length > MAX_DMS) return fout(`Hooguit ${MAX_DMS} DM's tegelijk.`);
  if ((await instellingen()).test_mode !== false) return fout("Testmodus staat aan: leden krijgen geen DM's.");
  const { data, error } = await db().from("members").select("id,discord_id,status,member_accounts(rsn,is_primary)").in("id", ids);
  if (error) return fout("Leden laden mislukt.");
  type Rij = { id: string; discord_id: string | null; status: string; member_accounts: { rsn: string; is_primary: boolean }[] };
  // Staat er al een DM klaar voor een lid, dan geen tweede (twee tabbladen, twee staffleden).
  const open = await db().from("bot_opdrachten").select("payload").eq("soort", "lid_dm").in("status", ["wachtend", "bezig"]);
  const bezig = new Set(((open.data ?? []) as { payload: { member_id?: string } }[]).map((o) => o.payload.member_id));
  const bereikbaar = ((data ?? []) as Rij[]).filter((l) => l.discord_id && l.status !== "verlaten" && !bezig.has(l.id));
  if (!bereikbaar.length) return fout("Niemand om te DM'en: geen Discord-koppeling, of er staat al een DM klaar.");
  await schrijf(db().from("bot_opdrachten").insert(bereikbaar.map((l) => {
    const rsn = (l.member_accounts.find((a) => a.is_primary) ?? l.member_accounts[0])?.rsn ?? "daar";
    return { soort: "lid_dm", aangevraagd_door: door, payload: { member_id: l.id, tekst: bericht.replaceAll("{naam}", rsn) } };
  })));
  await log(`DM klaargezet voor ${bereikbaar.length} ${bereikbaar.length === 1 ? "lid" : "leden"}`, door, "info",
    { actie: "lid.dm", details: { leden: bereikbaar.map((l) => l.id) } });
  const over = ids.length - bereikbaar.length;
  return ok(`${bereikbaar.length} DM${bereikbaar.length === 1 ? "" : "'s"} onderweg.${over ? ` ${over} overgeslagen (geen Discord, of er staat al een DM klaar).` : ""} De uitkomst staat bij Bot > Status.`);
}

export async function stuurLidDm(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const id = tekst(fd, "id");
    if (!UUID.test(id)) return fout("Lid niet gevonden.");
    return zetDms([id], tekst(fd, "dm"), door);
  });
}

/** Eén handeling voor alle aangevinkte leden. Ranks blijven bewust per lid: WOM is daarin leidend. */
export async function bulkLeden(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const ids = [...new Set(fd.getAll("ids").map(String))].filter((id) => UUID.test(id));
    if (!ids.length) return fout("Vink eerst leden aan.");
    if (ids.length > MAX_TEGELIJK) return fout(`Hooguit ${MAX_TEGELIJK} leden tegelijk.`);
    const wat = tekst(fd, "wat");
    if (wat === "dm") return zetDms(ids, tekst(fd, "dm"), door);
    const velden = wat === "vast" ? { manual_override: true }
      : wat === "los" ? { manual_override: false }
      : wat === "niveau:auto" ? { niveau_override: null }
      : ["niveau:beginner", "niveau:midgame", "niveau:endgame"].includes(wat) ? { niveau_override: wat.slice(7) }
      : null;
    if (!velden) return fout("Kies wat je wilt aanpassen.", "wat");
    let aantal = 0;
    try {
      for (let i = 0; i < ids.length; i += PER_VERZOEK) {
        const rijen = await schrijf<unknown[]>(db().from("members").update(velden).in("id", ids.slice(i, i + PER_VERZOEK)).select("id"));
        aantal += rijen?.length ?? 0;
      }
    } finally {
      // Gaat het halverwege mis, dan staat in het logboek wat er wel is aangepast.
      if (aantal) await log(`${aantal} leden tegelijk aangepast`, door, "info", { actie: "lid.bulk", details: { leden: ids, ...velden } });
    }
    return ok(`${aantal} leden aangepast.`);
  });
}

/** Alleen de eigenaar: wie krijgt storingen ook als DM. */
export async function slaStoringDmOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/instellingen", async (door) => {
    const id = tekst(fd, "storing_dm");
    if (id && !/^\d{15,22}$/.test(id)) return fout("Ongeldig Discord-ID.", "storing_dm");
    await schrijf(db().from("bot_settings").upsert({ key: "storing_dm_discord_id", value: id }, { onConflict: "key" }));
    await log(id ? "Storings-DM ingesteld" : "Storings-DM uitgezet", door);
    return ok(id ? "Storingen komen nu ook als DM." : "Storings-DM staat uit.");
  }, vereisEigenaar);
}
