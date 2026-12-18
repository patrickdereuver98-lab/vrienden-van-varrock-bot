"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { KANAAL_KEUZES, parseReacties, variabelen, vulIn, type Template } from "@/lib/domein/templates";
import { db } from "@/lib/supabase/admin";

const PAD = "/berichten";

async function haalTemplate(id: string): Promise<Template | null> {
  const { data } = await db().from("bericht_templates").select("*").eq("id", id).maybeSingle();
  return (data as Template | null) ?? null;
}

async function zetOpdracht(soort: "bericht_sturen" | "stemmen_tellen", berichtId: string, door: string) {
  await schrijf(db().from("bot_opdrachten").insert({ soort, aangevraagd_door: door, payload: { bericht_id: berichtId } }));
}

export async function slaTemplateOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const id = tekst(fd, "id");
    const naam = tekst(fd, "naam").slice(0, 60);
    const soort = tekst(fd, "soort") === "poll" ? "poll" : "bericht";
    const inhoud = String(fd.get("inhoud") ?? "").replace(/\r\n/g, "\n").trim();
    if (!naam) return fout("Geef het template een naam.", "naam");
    if (!inhoud) return fout("Het bericht is leeg.", "inhoud");
    if (inhoud.length > 2000) return fout(`Het bericht is ${inhoud.length} tekens; Discord staat er 2000 toe.`, "inhoud");
    const { reacties, fout: reactieFout } = parseReacties(tekst(fd, "reacties"));
    if (reactieFout) return fout(reactieFout, "reacties");
    if (soort === "poll" && reacties.length < 2) return fout("Een poll heeft minstens 2 reacties nodig om op te stemmen.", "reacties");
    const rij = { naam, soort, inhoud, reacties, updated_at: new Date().toISOString() };
    const res = id
      ? await db().from("bericht_templates").update(rij).eq("id", id)
      : await db().from("bericht_templates").insert(rij);
    if (res.error?.code === "23505") return fout("Er is al een template met deze naam.");
    await schrijf(Promise.resolve(res));
    await log(`Template ${id ? "bijgewerkt" : "aangemaakt"}: ${naam}`, door);
    return ok("Template opgeslagen.");
  });
}

export async function verwijderTemplate(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const t = await haalTemplate(tekst(fd, "id"));
    if (!t) return fout("Template niet gevonden.");
    await schrijf(db().from("bericht_templates").delete().eq("id", t.id));
    await log(`Template verwijderd: ${t.naam}`, door);
    return ok("Template verwijderd.");
  });
}

export async function verstuurBericht(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const t = await haalTemplate(tekst(fd, "template_id"));
    if (!t) return fout("Kies een template.");
    const kanaal = tekst(fd, "kanaal");
    if (!(KANAAL_KEUZES as readonly string[]).includes(kanaal)) return fout("Kies een kanaal.");
    const waarden = Object.fromEntries(variabelen(t.inhoud).map((v) => [v, tekst(fd, `var:${v}`)]));
    const leeg = Object.entries(waarden).filter(([, w]) => !w).map(([v]) => `[${v}]`);
    if (leeg.length) return fout(`Vul nog in: ${leeg.join(", ")}.`);
    const inhoud = vulIn(t.inhoud, waarden);
    if (inhoud.length > 2000) return fout(`Het bericht wordt ${inhoud.length} tekens; Discord staat er 2000 toe.`);
    const { data, error } = await db().from("verzonden_berichten").insert({
      template_id: t.id, titel: t.naam, soort: t.soort, kanaal, inhoud, reacties: t.reacties, door,
    }).select("id").single();
    if (error || !data?.id) return fout("Opslaan mislukt. Probeer het opnieuw.");
    await zetOpdracht("bericht_sturen", data.id, door);
    await log(`Bericht klaargezet: ${t.naam} → #${kanaal}`, door);
    return ok(`De bot plaatst het bericht binnen 30 seconden in #${kanaal}${t.reacties.length ? " en zet de reacties eronder" : ""}.`);
  });
}

export async function telStemmen(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const id = tekst(fd, "id");
    const { count } = await db().from("bot_opdrachten").select("id", { count: "exact", head: true })
      .eq("soort", "stemmen_tellen").in("status", ["wachtend", "bezig"]).contains("payload", { bericht_id: id });
    if (count) return fout("Het tellen staat al in de wachtrij.");
    await zetOpdracht("stemmen_tellen", id, door);
    return ok("De bot telt de stemmen binnen 30 seconden. Ververs daarna de pagina.");
  });
}
