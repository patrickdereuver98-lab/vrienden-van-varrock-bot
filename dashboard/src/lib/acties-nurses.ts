"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import * as data from "@/lib/data";
import { NURSE_RANK, controleerMain } from "@/lib/domein/nurses";
import { normaliseerRsn } from "@/lib/domein/osrs";
import { db } from "@/lib/supabase/admin";

/** Hangt een nurse aan het main-account van dezelfde speler. Aan rank of Discord verandert niets. */
export async function koppelNurse(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const id = tekst(fd, "id");
    const norm = normaliseerRsn(tekst(fd, "main"));
    if (!norm) return fout("Vul de RSN van de main in.", "main");
    const [leden, koppelingen] = await Promise.all([data.leden(), data.mainKoppelingen()]);
    if (!koppelingen) return fout("De database is nog niet bijgewerkt voor nurse-koppelingen.");
    const nurse = leden.find((l) => l.id === id);
    if (!nurse) return fout("Lid niet gevonden.");
    const main = leden.find((l) => l.rsn && normaliseerRsn(l.rsn) === norm) ?? null;
    const probleem = controleerMain(nurse, main, koppelingen);
    if (probleem || !main) return fout(probleem ?? "Lid niet gevonden.", "main");
    const vorigeId = koppelingen.get(id);
    if (vorigeId === main.id) return ok(`${nurse.rsn} hoort al bij ${main.rsn}.`);
    const rijen = await schrijf<unknown[]>(db().from("members").update({ main_member_id: main.id })
      .eq("id", id).eq("current_rank", NURSE_RANK).select("id"));
    if (!rijen?.length) return fout("Dit lid is net gewijzigd. Laad de pagina opnieuw.");
    const vorige = vorigeId ? leden.find((l) => l.id === vorigeId)?.rsn ?? null : null;
    await log(`Nurse ${nurse.rsn} gekoppeld aan main ${main.rsn}`, door, "info",
      { actie: "lid.nurse", details: { member_id: id, main: { van: vorige, naar: main.rsn } } });
    return ok(`${nurse.rsn} hoort nu bij ${main.rsn}.`);
  });
}

export async function ontkoppelNurse(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const id = tekst(fd, "id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fout("Lid niet gevonden.");
    const rijen = await schrijf<unknown[]>(db().from("members").update({ main_member_id: null })
      .eq("id", id).not("main_member_id", "is", null).select("id"));
    if (!rijen?.length) return fout("Deze nurse had al geen main.");
    await log(`Nurse ${tekst(fd, "rsn") || id} losgekoppeld van main ${tekst(fd, "main") || "onbekend"}`, door, "info",
      { actie: "lid.nurse", details: { member_id: id, main: { van: tekst(fd, "main") || null, naar: null } } });
    return ok("Losgekoppeld van de main.");
  });
}
