import "server-only";

import { fout, log, schrijf, type ActieResultaat } from "@/lib/actie-hulp";
import { clanpotBeheerders, winnaars } from "@/lib/data";
import { gp, prijsBoekingen, zelfdeHouder, type ClanpotDeel, type PrijsBoeking } from "@/lib/domein/clanpot";
import { metSoort } from "@/lib/domein/events";
import { normaliseerRsn } from "@/lib/domein/osrs";
import { toonTijd } from "@/lib/domein/tijd";
import { db } from "@/lib/supabase/admin";

// Een prijs die uit de clanpot komt: afvinken bij Prijzen boekt hem ook in de pot, zodat niemand hem dubbel invult.

export type PotKeuze = { houder: string; boekingen: Map<string, PrijsBoeking> };

/** Controleert alles vóór er iets wordt geschreven. Geeft de keuze terug, of een melding voor staff. */
export async function potKeuze(sleutels: string[], houderInvoer: string, bevestigd: boolean): Promise<PotKeuze | { melding: ActieResultaat }> {
  if (!houderInvoer) return { melding: fout("Uit wiens deel van de clanpot komt het?", "houder") };
  const [alle, delen, beheerders] = await Promise.all([
    winnaars(), schrijf<ClanpotDeel[]>(db().from("clanpot_delen").select("houder,bedrag")), clanpotBeheerders(),
  ]);
  const gekozen = alle.filter((w) => sleutels.includes(`${w.event_id}|${normaliseerRsn(w.rsn)}`));
  const { boekingen, geenBedrag } = prijsBoekingen(gekozen.map((w) => ({
    sleutel: `${w.event_id}|${normaliseerRsn(w.rsn)}`, rsn: w.rsn, prijs: w.prijs ?? null, event: metSoort(w.event_type, w.event_titel),
  })));
  if (geenBedrag.length) {
    const lijst = geenBedrag.map((p) => `${p.prijs ?? "?"} (${p.rsn})`).join(", ");
    return { melding: fout(`Alleen gp kan uit de clanpot. Vink dit apart af, zonder clanpot: ${lijst}.`) };
  }
  if (!bevestigd && gekozen.length) {
    // Misschien heeft iemand hem na het event al met de hand bij Clanpot ingevuld.
    const sinds = gekozen.map((w) => w.geeindigd_op).sort()[0];
    const eerder = await schrijf<{ wie: string | null; bedrag: number; created_at: string }[]>(db().from("clanpot_mutaties")
      .select("wie,bedrag,created_at").eq("soort", "uitkering").eq("status", "geteld").is("prijs", null).gte("created_at", sinds));
    const dubbel = boekingen.flatMap((b) => {
      const e = eerder.find((x) => normaliseerRsn(x.wie) === normaliseerRsn(b.wie) && Number(x.bedrag) === -b.bedrag);
      return e ? [`${gp(b.bedrag)} aan ${b.wie} (${toonTijd(e.created_at, "kort")})`] : [];
    });
    if (dubbel.length) {
      return { melding: { ok: false, toch: "Toch uit de clanpot boeken", bericht: `Staat al bij Clanpot: ${dubbel.join(", ")}.` } };
    }
  }
  const bekend = [...delen, ...beheerders.map((b) => ({ houder: b.rsn, bedrag: 0 }))];
  return { houder: zelfdeHouder(houderInvoer, bekend), boekingen: new Map(boekingen.map((b) => [b.sleutel, b])) };
}

export async function boekUitPot(keuze: PotKeuze, sleutel: string, door: string): Promise<void> {
  const b = keuze.boekingen.get(sleutel);
  if (!b) throw new Error("Deze prijs is intussen aangepast. Ververs de pagina.");
  const { error } = await db().from("clanpot_mutaties").insert({
    soort: "uitkering", bedrag: -b.bedrag, wie: b.wie, reden: b.reden, houder: keuze.houder, door, prijs: b.sleutel,
  });
  // 23505 = deze prijs staat al in de pot; dan is er niets meer te boeken.
  if (error && error.code !== "23505") throw new Error(`Opslaan mislukt: ${error.message}`);
}

/** Prijs teruggezet naar "nog uitkeren": de boeking uit de pot telt dan ook niet meer. */
export async function haalPrijsUitPot(sleutel: string, door: string): Promise<boolean> {
  const rijen = await schrijf<{ bedrag: number }[]>(db().from("clanpot_mutaties")
    .update({ status: "genegeerd", reden: `Prijs teruggezet door ${door}` })
    .eq("prijs", sleutel).eq("status", "geteld").select("bedrag"));
  if (!rijen?.length) return false;
  await log(`Clanpot: prijs van ${gp(Math.abs(Number(rijen[0].bedrag)))} teruggezet`, door, "info", { actie: "clanpot.verwijderd" });
  return true;
}
