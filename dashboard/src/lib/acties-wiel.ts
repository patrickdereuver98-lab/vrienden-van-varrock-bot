"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { AFGESTAAN, alsGp, CATEGORIEEN, configUit, gpBedrag } from "@/lib/domein/wiel";
import { gewijzigdeVelden } from "@/lib/domein/gewijzigd";
import { parseDiscordId } from "@/lib/domein/instellingen";
import { db } from "@/lib/supabase/admin";

// Wheel of Pets. Het dashboard schrijft instellingen en besluiten; de bot draait en plaatst (src/cogs/wiel.py).

const PAD = "/events/wiel";
const UUID = /^[0-9a-f-]{36}$/i;

export async function bewaarWiel(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    let kanaal: string | null, rol: string | null, rolSkilling: string | null;
    try {
      kanaal = parseDiscordId(tekst(fd, "kanaal"));
    } catch (e) {
      return fout((e as Error).message, "kanaal");
    }
    try {
      rol = parseDiscordId(tekst(fd, "rol_id"));
    } catch (e) {
      return fout((e as Error).message, "rol_id");
    }
    try {
      rolSkilling = parseDiscordId(tekst(fd, "rol_id_skilling"));
    } catch (e) {
      return fout((e as Error).message, "rol_id_skilling");
    }
    const ingevuld = configUit({
      elke_maanden: tekst(fd, "elke_maanden"), aankondig_dagen: tekst(fd, "aankondig_dagen"),
      prijs: tekst(fd, "prijs"), rol_id: rol ?? "", rol_id_skilling: rolSkilling ?? "", bericht: tekst(fd, "bericht"),
    });
    // Alles staat in één rij: neem over wat er nu staat en verander alleen wat staff zelf wijzigde.
    const gewijzigd = gewijzigdeVelden(fd);
    const nu = await schrijf<{ value: unknown } | null>(db().from("bot_settings").select("value").eq("key", "wiel").maybeSingle());
    const config = { ...ingevuld, ...(gewijzigd && nu
      ? Object.fromEntries(Object.entries(configUit(nu.value)).filter(([k]) => !gewijzigd.has(k))) : {}) };
    const metKanaal = gewijzigd?.has("kanaal") !== false;
    const rijen: { key: string; value: unknown }[] = [{ key: "wiel", value: config }];
    if (metKanaal && kanaal) rijen.push({ key: "channel_wiel", value: kanaal });
    await schrijf(db().from("bot_settings").upsert(rijen));
    if (metKanaal && !kanaal) await schrijf(db().from("bot_settings").delete().eq("key", "channel_wiel"));
    await log("Wheel of Pets: instellingen opgeslagen", door, "info", { actie: "wiel.instellingen", details: { ...config, ...(metKanaal ? { kanaal } : {}) } });
    return ok("Opgeslagen.");
  });
}

/** Draaien (leeg = alle wielen) of een pet zonder draaien op het wiel zetten: de bot voert het uit. */
export async function wielOpdracht(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const soort = tekst(fd, "pet") && tekst(fd, "actie") !== "draai" ? "wiel_zet" : "wiel_draai";
    const categorie = tekst(fd, "categorie").slice(0, 30);
    // Per wiel één taak tegelijk; het andere wiel kan gewoon.
    const open = await schrijf<{ payload: { categorie?: string } | null }[]>(db().from("bot_opdrachten")
      .select("payload").in("soort", ["wiel_draai", "wiel_zet"]).in("status", ["wachtend", "bezig"]));
    if (open.some((o) => !categorie || !o.payload?.categorie || o.payload.categorie === categorie)) {
      return fout("De bot is hier nog mee bezig. Wacht even.");
    }
    await schrijf(db().from("bot_opdrachten").insert({
      soort, aangevraagd_door: door, payload: { categorie, pet: tekst(fd, "pet").slice(0, 60), door },
    }));
    return ok("Klaargezet. De bot doet het binnen 30 seconden.");
  });
}

/** Screenshot goedkeuren (met de ronde van de gekozen pet) of afkeuren. */
export async function keurWiel(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const id = tekst(fd, "id");
    if (!UUID.test(id)) return fout("Inzending niet gevonden.");
    const goed = tekst(fd, "besluit") === "goed";
    const velden: Record<string, unknown> = {
      status: goed ? "goedgekeurd" : "afgekeurd", gemeld: false, beoordeeld_door: door,
      beoordeeld_op: new Date().toISOString(), reden: `${goed ? "Goedgekeurd" : "Afgekeurd"} door staff (${door}).`,
    };
    if (goed) {
      const rondeId = tekst(fd, "ronde_id");
      if (!UUID.test(rondeId)) return fout("Kies om welke pet het gaat.", "ronde_id");
      const ronde = await schrijf<{ pet: string; winnaar_inzending: string | null } | null>(
        db().from("wiel_rondes").select("pet,winnaar_inzending").eq("id", rondeId).maybeSingle());
      if (!ronde || ronde.winnaar_inzending) return fout("Deze pet is intussen al gewonnen.", "ronde_id");
      Object.assign(velden, { ronde_id: rondeId, pet: ronde.pet });
    }
    const rijen = await schrijf<unknown[]>(db().from("wiel_inzendingen").update(velden)
      .eq("id", id).eq("status", "twijfel").select("id"));
    if (!rijen?.length) return fout("Deze screenshot is al beoordeeld.");
    await log(`Wheel of Pets: screenshot ${goed ? "goedgekeurd" : "afgekeurd"}`, door, "info",
      { actie: "wiel.keuren", details: { inzending_id: id } });
    return ok(goed ? "Goedgekeurd. De bot draait binnen een minuut een nieuwe pet." : "Afgekeurd.");
  });
}

export async function wielPrijsUitgekeerd(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const id = tekst(fd, "id");
    if (!UUID.test(id)) return fout("Inzending niet gevonden.");
    const uit = tekst(fd, "uitgekeerd") === "ja";
    await schrijf(db().from("wiel_inzendingen").update({ prijs_uitgekeerd: uit }).eq("id", id));
    await log(`Wheel of Pets: prijs ${uit ? "uitgekeerd" : "toch niet uitgekeerd"}`, door, "info",
      { actie: "wiel.prijs", details: { inzending_id: id } });
    return ok(uit ? "Afgevinkt." : "Weer open.");
  });
}

/** De winnaar staat zijn prijs af: het bedrag komt bovenop dat van de eerstvolgende winnaar. */
export async function wielPrijsAfstaan(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const id = tekst(fd, "id");
    if (!UUID.test(id)) return fout("Inzending niet gevonden.");
    const winst = await schrijf<{ prijs: string | null; prijs_uitgekeerd: boolean } | null>(
      db().from("wiel_inzendingen").select("prijs,prijs_uitgekeerd").eq("id", id).maybeSingle());
    if (!winst?.prijs || winst.prijs_uitgekeerd) return fout("Deze prijs staat niet meer open.");
    const inst = await schrijf<{ key: string; value: unknown }[]>(
      db().from("bot_settings").select("key,value").in("key", ["wiel", "wiel_bonus"]));
    const waarde = (k: string) => inst.find((r) => r.key === k)?.value;
    const bedrag = gpBedrag(winst.prijs);
    const basis = gpBedrag(String(waarde("wiel_bonus") || configUit(waarde("wiel")).prijs));
    if (!bedrag || !basis) return fout("Ik kan dit bedrag niet optellen. Zet de prijs als getal, zoals 5.000.000 gp.");
    // Alleen wie de prijs hier van open naar afgestaan zet, telt hem bij de pot.
    const rijen = await schrijf<unknown[]>(db().from("wiel_inzendingen")
      .update({ prijs: `${winst.prijs} ${AFGESTAAN}`, prijs_uitgekeerd: true })
      .eq("id", id).eq("prijs_uitgekeerd", false).select("id"));
    if (!rijen?.length) return fout("Deze prijs staat niet meer open.");
    const pot = alsGp(basis + bedrag);
    await schrijf(db().from("bot_settings").upsert({ key: "wiel_bonus", value: pot }));
    await log(`Wheel of Pets: ${winst.prijs} afgestaan, de volgende winnaar krijgt ${pot}`, door, "info",
      { actie: "wiel.prijs", details: { inzending_id: id } });
    return ok(`De volgende winnaar krijgt ${pot}.`);
  });
}

/** Pet uit het wiel halen of terugzetten. */
export async function wielPetActief(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const naam = tekst(fd, "naam");
    const actief = tekst(fd, "actief") === "ja";
    await schrijf(db().from("wiel_pets").update({ actief }).eq("naam", naam));
    await log(`Wheel of Pets: ${naam} ${actief ? "weer op" : "van"} het wiel`, door, "info", { actie: "wiel.pet" });
    return ok(actief ? "Staat weer op het wiel." : "Van het wiel gehaald.");
  });
}

/** Pet naar het andere wiel verplaatsen. */
export async function wielPetCategorie(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const naam = tekst(fd, "naam");
    const categorie = tekst(fd, "categorie");
    if (!CATEGORIEEN.includes(categorie)) return fout("Onbekende categorie.");
    await schrijf(db().from("wiel_pets").update({ categorie }).eq("naam", naam));
    await log(`Wheel of Pets: ${naam} naar ${categorie}`, door, "info", { actie: "wiel.pet" });
    return ok(`Staat nu bij ${categorie}.`);
  });
}
