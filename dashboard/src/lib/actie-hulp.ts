import "server-only";

import { revalidatePath } from "next/cache";

import { vereisBeheerder } from "@/lib/auth";
import { foutRegel, isSysteemFout, type Wijzigingen } from "@/lib/domein/logboek";
import { db } from "@/lib/supabase/admin";

// Gedeelde hulpjes voor de server actions (acties.ts en acties-accounts.ts).

/**
 * `veld` = naam van het formulierveld waar de fout zit; het formulier zet daar de focus.
 * `houd` = de pagina niet verversen: anders is weg wat staff had ingevuld, en de melding ook.
 * `toch` = tekst van een knop waarmee je hetzelfde nog eens verstuurt, nu met `bevestigd=ja`.
 */
export type ActieResultaat = { ok: boolean; bericht: string; veld?: string; toch?: string; houd?: boolean } | null;

export const tekst = (fd: FormData, naam: string) => String(fd.get(naam) ?? "").trim();
export const ok = (bericht: string): ActieResultaat => ({ ok: true, bericht });
export const fout = (bericht: string, veld?: string): ActieResultaat =>
  (veld ? { ok: false, bericht, veld } : { ok: false, bericht });

/** Fout die bij één formulierveld hoort. `beveiligd` maakt er een melding mét veld van. */
export class VeldFout extends Error {
  constructor(readonly veld: string, bericht: string) {
    super(bericht);
  }
}

/** Voert een controle uit en koppelt een eventuele fout aan het veld `veld`. */
export function opVeld<T>(veld: string, werk: () => T): T {
  try {
    return werk();
  } catch (e) {
    throw new VeldFout(veld, e instanceof Error ? e.message : String(e));
  }
}

/**
 * Regel in het logboek: wie (`door`) deed wat. `actie` is een korte code om op te filteren
 * (bv. "lid.bijwerken"), `details` bewaart wat er veranderde (veld → van/naar).
 * Mag een actie nooit laten mislukken: een logfout wordt alleen op de server gelogd.
 */
export async function log(bericht: string, door: string, niveau = "info",
  extra: { actie?: string; details?: Wijzigingen | Record<string, unknown> } = {}) {
  const { error } = await db().from("bot_log").insert({
    bericht: bericht.slice(0, 2000), niveau, bron: "dashboard", door,
    actie: extra.actie ?? null, details: extra.details && Object.keys(extra.details).length ? extra.details : null,
  });
  if (error) console.error("Logboekregel niet opgeslagen:", error.message);
}

/**
 * Voert `werk` uit na de toegangscheck; fouten worden een nette melding i.p.v. een crash.
 * `pad` is de pagina die daarna ververst; "*" ververst het hele dashboard.
 */
export async function beveiligd(
  pad: string,
  werk: (door: string) => Promise<ActieResultaat>,
  check: () => Promise<string> = vereisBeheerder,
): Promise<ActieResultaat> {
  const door = await check(); // buiten try: redirect() moet kunnen doorgooien
  try {
    const resultaat = await werk(door);
    if (resultaat?.houd) return resultaat;
    if (pad === "*") revalidatePath("/", "layout");
    else revalidatePath(pad);
    return resultaat;
  } catch (e) {
    if (e instanceof VeldFout) return fout(e.message, e.veld);
    // Database- en programmeerfouten in het logboek; bij herhaling meldt de bot een storing in Discord.
    if (isSysteemFout(e)) await log(foutRegel(pad === "*" ? "/" : pad, e), door, "fout", { actie: "fout" });
    return fout(e instanceof Error ? e.message : "Er ging iets mis.");
  }
}

export async function schrijf<T = unknown>(res: PromiseLike<{ error: { message: string } | null; data: unknown }>): Promise<T> {
  const { error, data } = await res;
  if (error) throw new Error(`Opslaan mislukt: ${error.message}`);
  return data as T;
}
