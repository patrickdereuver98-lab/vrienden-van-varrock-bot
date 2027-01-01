"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import * as data from "@/lib/data";
import { maatjeProbleem } from "@/lib/domein/nieuw";
import { normaliseerRsn } from "@/lib/domein/osrs";
import { db } from "@/lib/supabase/admin";

/** Zet wie een nieuw lid op weg helpt. Leeg = geen maatje. Alleen voor staff; er gaat niets naar Discord. */
export async function zetMaatje(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/leden", async (door) => {
    const id = tekst(fd, "id");
    const norm = normaliseerRsn(tekst(fd, "maatje"));
    const [leden, maatjes] = await Promise.all([data.leden(), data.maatjes()]);
    const lid = leden.find((l) => l.id === id);
    if (!lid) return fout("Lid niet gevonden.");
    const maatje = norm ? leden.find((l) => l.rsn && normaliseerRsn(l.rsn) === norm && l.status !== "verlaten")
      ?? leden.find((l) => l.rsn && normaliseerRsn(l.rsn) === norm) ?? null : null;
    const probleem = norm ? maatjeProbleem(lid, maatje) : null;
    if (probleem) return fout(probleem, "maatje");
    const vorigeId = maatjes.get(id) ?? null;
    if (vorigeId === (maatje?.id ?? null)) return ok("Er is niets gewijzigd.");
    const rijen = await schrijf<unknown[]>(db().from("members").update({ maatje_member_id: maatje?.id ?? null }).eq("id", id).select("id"));
    if (!rijen?.length) return fout("Dit lid is net gewijzigd. Laad de pagina opnieuw.");
    const vorige = leden.find((l) => l.id === vorigeId)?.rsn ?? null;
    await log(maatje ? `${maatje.rsn} is nu het maatje van ${lid.rsn}` : `${lid.rsn} heeft geen maatje meer`, door, "info",
      { actie: "lid.maatje", details: { member_id: id, maatje: { van: vorige, naar: maatje?.rsn ?? null } } });
    return ok(maatje ? `${maatje.rsn} is nu het maatje van ${lid.rsn}. Laat het ${maatje.rsn} zelf even weten.` : "Maatje weggehaald.");
  });
}
