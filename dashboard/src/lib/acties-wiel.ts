"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { CATEGORIEEN, configUit } from "@/lib/domein/wiel";
import { parseDiscordId } from "@/lib/domein/instellingen";
import { lokaalNaarUtc } from "@/lib/domein/tijd";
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
    const config = configUit({
      elke_maanden: tekst(fd, "elke_maanden"), aankondig_dagen: tekst(fd, "aankondig_dagen"),
      prijs: tekst(fd, "prijs"), rol_id: rol ?? "", rol_id_skilling: rolSkilling ?? "",
    });
    const rijen: { key: string; value: unknown }[] = [{ key: "wiel", value: config }];
    if (kanaal) rijen.push({ key: "channel_wiel", value: kanaal });
    // Leeg datumveld = de bot kiest zelf (nu plus de gekozen periode). Ongewijzigd = niets aanraken.
    const volgende = tekst(fd, "volgende");
    if (volgende === tekst(fd, "volgende_was")) {
      // "Elke 0 maanden" zet ook de al geplande draai uit.
      const oud = await schrijf<{ value: unknown } | null>(db().from("bot_settings").select("value").eq("key", "wiel").maybeSingle());
      if (config.elke_maanden === 0 && configUit(oud?.value).elke_maanden > 0) rijen.push({ key: "wiel_volgende", value: "" });
    } else {
      let waarde = "";
      if (volgende) {
        let moment: Date;
        try {
          moment = lokaalNaarUtc(volgende);
        } catch {
          return fout("Kies een geldige datum en tijd.", "volgende");
        }
        if (moment <= new Date()) return fout("Kies een moment in de toekomst.", "volgende");
        waarde = moment.toISOString();
      }
      rijen.push({ key: "wiel_volgende", value: waarde });
    }
    await schrijf(db().from("bot_settings").upsert(rijen));
    if (!kanaal) await schrijf(db().from("bot_settings").delete().eq("key", "channel_wiel"));
    await log("Wheel of Pets: instellingen opgeslagen", door, "info", { actie: "wiel.instellingen", details: { ...config, kanaal } });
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
