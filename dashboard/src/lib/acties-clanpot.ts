"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { gp, leesBedrag, uitkeringBericht, zelfdeHouder, type ClanpotDeel } from "@/lib/domein/clanpot";
import { clanpotBeheerders } from "@/lib/data";
import { normaliseerRsn } from "@/lib/domein/osrs";
import { geleden } from "@/lib/domein/tijd";
import { db } from "@/lib/supabase/admin";

// Clanpot. Het dashboard legt vast; de bot leest screenshots en plaatst de updates (src/cogs/clanpot.py).

const PAD = "/events/clanpot";
const UUID = /^[0-9a-f-]{36}$/i;

async function stand(): Promise<number> {
  const rij = await schrijf<{ stand: number }>(db().from("clanpot_stand").select("stand").single());
  return Number(rij.stand);
}

const delen = () => schrijf<ClanpotDeel[]>(db().from("clanpot_delen").select("houder,bedrag"));

async function botBezig(): Promise<boolean> {
  const open = await schrijf<unknown[]>(db().from("bot_opdrachten").select("id")
    .eq("soort", "clanpot_bericht").in("status", ["wachtend", "bezig"]).limit(1));
  return open.length > 0;
}

/** `donatieIds` staan in het bericht; de bot zet ze na het plaatsen op gemeld. */
async function zetBericht(bericht: string, door: string, mutatieId = "", donatieIds: string[] = []) {
  const { error } = await db().from("bot_opdrachten").insert({
    soort: "clanpot_bericht", aangevraagd_door: door, payload: { tekst: bericht, mutatie_id: mutatieId, donatie_ids: donatieIds },
  });
  // De database laat er maar één tegelijk toe.
  if (error?.code === "23505") throw new Error("De bot plaatst nog een bericht. Wacht even.");
  if (error) throw new Error(`Opslaan mislukt: ${error.message}`);
}

/** Hoe lang dezelfde boeking nog als dubbele klik telt. */
const DUBBEL_MINUTEN = 10;
/** Een prijs die bij Prijzen al uit de pot is geboekt, vult iemand soms later nog eens met de hand in. */
const PRIJS_DAGEN = 14;

/** Is precies deze regel net al geboekt? Dan eerst vragen: het kan een tweede klik of tweede tabblad zijn. */
async function netGeboekt(fd: FormData, soort: "donatie" | "uitkering", bedrag: number, wie: string): Promise<ActieResultaat> {
  if (fd.get("bevestigd") === "ja") return null;
  const rijen = await schrijf<{ wie: string | null; created_at: string; door: string | null; prijs: string | null }[]>(db().from("clanpot_mutaties")
    .select("wie,created_at,door,prijs").eq("soort", soort).eq("bedrag", bedrag).neq("status", "genegeerd")
    .gte("created_at", new Date(Date.now() - PRIJS_DAGEN * 86_400_000).toISOString()));
  const net = Date.now() - DUBBEL_MINUTEN * 60_000;
  const eerder = rijen.find((r) => normaliseerRsn(r.wie) === normaliseerRsn(wie) && (!!r.prijs || Date.parse(r.created_at) >= net));
  if (!eerder) return null;
  return {
    ok: false, toch: "Toch nog een keer boeken",
    bericht: `${gp(Math.abs(bedrag))} ${soort === "donatie" ? "van" : "aan"} ${wie} is al geboekt${eerder.prijs ? " als prijs" : ""}${eerder.door ? ` door ${eerder.door}` : ""}, ${geleden(eerder.created_at)}.`,
  };
}

export async function doneer(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const bedrag = leesBedrag(tekst(fd, "bedrag"));
    if (!bedrag) return fout("Vul een bedrag in, bijvoorbeeld 20M.", "bedrag");
    const wie = tekst(fd, "wie").slice(0, 80);
    if (!wie) return fout("Van wie is de donatie?", "wie");
    const dubbel = await netGeboekt(fd, "donatie", bedrag, wie);
    if (dubbel) return dubbel;
    const houder = zelfdeHouder(tekst(fd, "houder"), await delen()) || null;
    await schrijf(db().from("clanpot_mutaties").insert({ soort: "donatie", bedrag, wie, houder, door }));
    await log(`Clanpot: donatie van ${gp(bedrag)} door ${wie}`, door, "info", { actie: "clanpot.donatie" });
    return ok(`${gp(bedrag)} van ${wie} toegevoegd.`);
  });
}

/** Uitkering vastleggen; met de knop "posten" gaat ook meteen het bericht naar Discord. */
export async function keerUit(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const bedrag = leesBedrag(tekst(fd, "bedrag"));
    if (!bedrag) return fout("Vul een bedrag in, bijvoorbeeld 20M.", "bedrag");
    const wie = tekst(fd, "wie").slice(0, 80);
    if (!wie) return fout("Aan wie is uitgekeerd?", "wie");
    const reden = tekst(fd, "reden").slice(0, 200);
    const posten = tekst(fd, "actie") === "posten";
    const houder = zelfdeHouder(tekst(fd, "houder"), await delen()) || null;
    if (!houder) return fout("Uit wiens deel komt het?", "houder");
    const dubbel = await netGeboekt(fd, "uitkering", -bedrag, wie);
    if (dubbel) return dubbel;
    if (posten && await botBezig()) return fout("De bot plaatst nog een bericht. Wacht even.");
    const rij = await schrijf<{ id: string }>(db().from("clanpot_mutaties")
      .insert({ soort: "uitkering", bedrag: -bedrag, wie, reden: reden || null, houder, door }).select("id").single());
    await log(`Clanpot: ${gp(bedrag)} uitgekeerd aan ${wie}`, door, "info", { actie: "clanpot.uitkering", details: { reden, houder } });
    if (!posten) return ok("Vastgelegd. Het bericht staat klaar bij Update posten.");
    try {
      await zetBericht(uitkeringBericht({ bedrag, wie, reden }, await stand()), door, rij.id);
    } catch {
      // De uitkering staat er al: geen fout tonen, anders voert iemand hem nog eens in.
      return ok("Uitkering vastgelegd, maar het bericht is niet klaargezet. Post het bij Update posten.");
    }
    return ok("Vastgelegd. De bot plaatst het bericht binnen 30 seconden.");
  });
}

/** Zetten wat er echt in iemands deel zit; het verschil wordt een correctie. */
export async function zetStand(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const nieuw = leesBedrag(tekst(fd, "stand"));
    if (nieuw === null) return fout("Vul in wat er nu in dat deel zit, bijvoorbeeld 323M.", "stand");
    const nu = await delen();
    // Ook een beheerder met een leeg deel houdt zijn eigen schrijfwijze.
    const bekend = [...nu, ...(await clanpotBeheerders()).map((b) => ({ houder: b.rsn, bedrag: 0 }))];
    const houder = zelfdeHouder(tekst(fd, "houder"), bekend);
    if (!houder) return fout("Van wie is dit deel?", "houder");
    const verschil = nieuw - Number(nu.find((d) => d.houder === houder)?.bedrag ?? 0);
    if (!verschil) return ok("Dat klopt al.");
    await schrijf(db().from("clanpot_mutaties").insert({ soort: "correctie", bedrag: verschil, houder, door }));
    await log(`Clanpot: deel van ${houder} gezet op ${gp(nieuw)}`, door, "info", { actie: "clanpot.stand", details: { houder, verschil } });
    return ok(`Deel van ${houder} is nu ${gp(nieuw)}.`);
  });
}

/** Alles wat nog niet verdeeld is in iemands deel zetten. De totale stand verandert niet. */
export async function verdeel(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const houder = zelfdeHouder(tekst(fd, "houder"), await delen());
    if (!houder) return fout("Kies een deel.");
    await schrijf(db().from("clanpot_mutaties").update({ houder }).eq("status", "geteld").is("houder", null));
    await log(`Clanpot: nieuwe donaties bij ${houder} gezet`, door, "info", { actie: "clanpot.verdeel", details: { houder } });
    return ok(`Staat nu bij ${houder}.`);
  });
}

export async function postUpdate(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const bericht = tekst(fd, "tekst");
    if (!bericht) return fout("Het bericht is leeg.", "tekst");
    if (bericht.length > 1800) return fout("Maximaal 1800 tekens.", "tekst");
    if (await botBezig()) return fout("De bot plaatst nog een bericht. Wacht even.");
    const mutatie = tekst(fd, "mutatie_id");
    const donaties = tekst(fd, "donatie_ids").split(",").filter((id) => UUID.test(id));
    await zetBericht(bericht, door, UUID.test(mutatie) ? mutatie : "", donaties);
    await log("Clanpot: update geplaatst", door, "info", { actie: "clanpot.bericht", details: { bericht } });
    return ok("De bot plaatst het bericht binnen 30 seconden.");
  });
}

/** Een screenshot die de bot niet zelf telde: toevoegen (met het bedrag dat staff ziet) of niet. */
export async function keurClanpot(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const id = tekst(fd, "id");
    if (!UUID.test(id)) return fout("Screenshot niet gevonden.");
    const tellen = tekst(fd, "besluit") === "goed";
    const velden: Record<string, unknown> = { status: tellen ? "geteld" : "genegeerd", door, reactie_open: true };
    if (tellen) {
      const bedrag = leesBedrag(tekst(fd, "bedrag"));
      if (!bedrag) return fout("Vul het bedrag in, bijvoorbeeld 5M.", "bedrag");
      Object.assign(velden, { soort: "donatie", bedrag, wie: tekst(fd, "wie").slice(0, 80) || null, reden: null });
    }
    const rijen = await schrijf<unknown[]>(db().from("clanpot_mutaties").update(velden)
      .eq("id", id).eq("status", "twijfel").select("id"));
    if (!rijen?.length) return fout("Deze screenshot is al beoordeeld.");
    await log(`Clanpot: screenshot ${tellen ? "geteld" : "niet geteld"}`, door, "info",
      { actie: "clanpot.keuren", details: { mutatie_id: id } });
    return ok(tellen ? "Toegevoegd aan de pot." : "Telt niet mee.");
  });
}

/** Een regel uit de stand halen. Er wordt niets gewist. */
export async function haalUitStand(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const id = tekst(fd, "id");
    if (!UUID.test(id)) return fout("Regel niet gevonden.");
    const weg = { status: "genegeerd", reden: `Verwijderd door ${door}`, reactie_open: true };
    const rijen = await schrijf<{ bedrag: number; hash: string | null; message_id: string | null }[]>(
      db().from("clanpot_mutaties").update(weg).eq("id", id).eq("status", "geteld").select("bedrag,hash,message_id"));
    if (!rijen?.length) return fout("Deze regel telt al niet meer.");
    // Een coffer-opname staat als twee regels; één weghalen zou de stand veranderen.
    const opname = rijen[0].hash?.match(/^(spel:uit:.*):(van|naar)$/);
    if (opname) {
      await schrijf(db().from("clanpot_mutaties").update(weg).eq("message_id", rijen[0].message_id)
        .in("hash", [`${opname[1]}:van`, `${opname[1]}:naar`]).eq("status", "geteld"));
    }
    await log(`Clanpot: regel van ${gp(Number(rijen[0].bedrag))} verwijderd`, door, "info",
      { actie: "clanpot.verwijderd", details: { mutatie_id: id } });
    return ok("Verwijderd.");
  });
}
