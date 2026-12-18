import "server-only";

import { revalidatePath } from "next/cache";

import { vereisBeheerder } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";

// Gedeelde hulpjes voor de server actions (acties.ts en acties-accounts.ts).

/** `veld` = naam van het formulierveld waar de fout zit; het formulier zet daar de focus. */
export type ActieResultaat = { ok: boolean; bericht: string; veld?: string } | null;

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

export async function log(bericht: string, door: string, niveau = "info") {
  await db().from("bot_log").insert({ bericht: `${bericht} (door ${door})`.slice(0, 2000), niveau, bron: "dashboard" });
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
    if (pad === "*") revalidatePath("/", "layout");
    else revalidatePath(pad);
    return resultaat;
  } catch (e) {
    if (e instanceof VeldFout) return fout(e.message, e.veld);
    return fout(e instanceof Error ? e.message : "Er ging iets mis.");
  }
}

export async function schrijf<T = unknown>(res: PromiseLike<{ error: { message: string } | null; data: unknown }>): Promise<T> {
  const { error, data } = await res;
  if (error) throw new Error(`Opslaan mislukt: ${error.message}`);
  return data as T;
}
