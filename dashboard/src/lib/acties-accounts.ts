"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { huidigeToegang, vereisAdmin } from "@/lib/auth";
import {
  MAX_WACHTENDE_AANVRAGEN, controleerGebruikersnaam, controleerWachtwoord, internEmail, loginNaarEmail,
  normaliseerGebruikersnaam,
} from "@/lib/domein/accounts";
import { db } from "@/lib/supabase/admin";
import { authClient } from "@/lib/supabase/server";

// Inloggen, aanmelden en het beheer van dashboardaccounts.

const remRaden = () => new Promise((r) => setTimeout(r, 800));

/**
 * Mislukte inlogpoging in het logboek. Alleen de naam als die echt bestaat (een getypt wachtwoord
 * in het naamveld komt er zo nooit in), en hooguit 20 regels per 10 minuten tegen volspammen.
 */
async function logMisluktInloggen(invoer: string) {
  const { count } = await db().from("bot_log").select("id", { count: "exact", head: true })
    .eq("actie", "inloggen.mislukt").gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
  if ((count ?? 0) >= 20) return;
  const naam = normaliseerGebruikersnaam(invoer);
  const { data } = controleerGebruikersnaam(naam) ? { data: null }
    : await db().from("dashboard_gebruikers").select("gebruikersnaam").eq("gebruikersnaam", naam).maybeSingle();
  await log(data ? `Mislukte inlogpoging voor ${data.gebruikersnaam}` : "Mislukte inlogpoging (onbekende naam)",
    data?.gebruikersnaam ?? "onbekend", "waarschuwing", { actie: "inloggen.mislukt" });
}

// ------------------------------------------------------------------ inloggen
export async function inloggen(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const invoer = tekst(fd, "naam");
  const wachtwoord = String(fd.get("wachtwoord") ?? "");
  const supabase = await authClient();
  const { error } = invoer && wachtwoord
    ? await supabase.auth.signInWithPassword({ email: loginNaarEmail(invoer), password: wachtwoord })
    : { error: true };
  if (error) {
    if (invoer) await logMisluktInloggen(invoer);
    await remRaden();
    return fout("Inloggen mislukt. Controleer je gebruikersnaam en wachtwoord.");
  }
  const toegang = await huidigeToegang();
  if (toegang.soort === "toegang") await log("Ingelogd met wachtwoord", toegang.naam, "info", { actie: "inloggen" });
  if (toegang.soort !== "toegang") {
    await supabase.auth.signOut();
    return fout({
      wachtend: "Je aanvraag is nog niet goedgekeurd. Een admin moet je eerst toegang geven.",
      geweigerd: "Je hebt geen toegang (meer) tot het dashboard.",
      geen: "Dit account heeft geen toegang tot het dashboard.",
    }[toegang.soort]);
  }
  redirect("/");
}

export async function inloggenMetDiscord() {
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const supabase = await authClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "discord",
    options: { redirectTo: `${origin}/auth/callback`, scopes: "identify email" },
  });
  if (error || !data.url) redirect("/login?melding=mislukt");
  redirect(data.url);
}

export async function uitloggen() {
  const toegang = await huidigeToegang();
  if (toegang.soort === "toegang") await log("Uitgelogd", toegang.naam, "info", { actie: "uitloggen" });
  const supabase = await authClient();
  await supabase.auth.signOut();
  redirect("/login");
}

// ------------------------------------------------------------------ aanmelden
export async function aanmelden(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  const naam = normaliseerGebruikersnaam(tekst(fd, "naam"));
  const wachtwoord = String(fd.get("wachtwoord") ?? "");
  const naamFout = controleerGebruikersnaam(naam);
  if (naamFout) return fout(naamFout, "naam");
  const wachtwoordFout = controleerWachtwoord(wachtwoord, String(fd.get("herhaling") ?? ""), naam);
  if (wachtwoordFout) return fout(wachtwoordFout, "wachtwoord");

  try {
    const { count } = await db().from("dashboard_gebruikers")
      .select("user_id", { count: "exact", head: true }).eq("status", "wachtend");
    if ((count ?? 0) >= MAX_WACHTENDE_AANVRAGEN) {
      return fout("Er staan al veel aanvragen open. Probeer het later opnieuw of vraag een admin.");
    }
    const bestaand = await schrijf<{ user_id: string } | null>(
      db().from("dashboard_gebruikers").select("user_id").eq("gebruikersnaam", naam).maybeSingle());
    if (bestaand) {
      await remRaden();
      return fout("Deze gebruikersnaam is al bezet.");
    }

    // Via de admin-API: openbare aanmeldingen in Supabase kunnen dichtblijven.
    const { data, error } = await db().auth.admin.createUser({
      email: internEmail(naam), password: wachtwoord, email_confirm: true,
      user_metadata: { gebruikersnaam: naam },
    });
    if (error || !data.user) {
      return fout(error?.code === "email_exists" ? "Deze gebruikersnaam is al bezet." : "Aanmelden mislukt, probeer het later opnieuw.");
    }
    const { error: rijFout } = await db().from("dashboard_gebruikers").insert({ user_id: data.user.id, gebruikersnaam: naam });
    if (rijFout) {
      await db().auth.admin.deleteUser(data.user.id); // geen half account achterlaten
      return fout("Aanmelden mislukt, probeer het later opnieuw.");
    }
    await log(`Nieuwe aanvraag voor dashboardtoegang: ${naam}`, naam);
  } catch {
    return fout("Aanmelden mislukt, probeer het later opnieuw.");
  }
  redirect(`/aanmelden/ontvangen?naam=${encodeURIComponent(naam)}`); // buiten try: redirect gooit door
}

// ------------------------------------------------------------------ gebruikersbeheer (admin)
const BEHEER_ACTIES = ["goedkeuren", "weigeren", "admin", "beheerder", "verwijderen"] as const;
type BeheerActie = (typeof BEHEER_ACTIES)[number];

export async function beheerGebruiker(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  let ikZelf = "";
  return beveiligd("/gebruikers", async (door) => {
    const id = tekst(fd, "id");
    const actie = tekst(fd, "actie") as BeheerActie;
    if (!BEHEER_ACTIES.includes(actie)) return fout("Onbekende actie.");
    if (id === ikZelf) return fout("Je kunt je eigen account hier niet aanpassen.");

    const rij = await schrijf<{ gebruikersnaam: string; status: string; rol: string; eigenaar: boolean } | null>(
      db().from("dashboard_gebruikers").select("gebruikersnaam,status,rol,eigenaar").eq("user_id", id).maybeSingle());
    if (!rij) return fout("Account niet gevonden.");
    if (rij.eigenaar) return fout("Dit is het account van de eigenaar. Dat kun je hier niet aanpassen.");
    const beoordeeld = { beoordeeld_door: door, beoordeeld_op: new Date().toISOString() };

    if (actie === "verwijderen") {
      const { error } = await db().auth.admin.deleteUser(id); // de rij verdwijnt mee (cascade)
      if (error) return fout(`Verwijderen mislukt: ${error.message}`);
      await log(`Dashboardaccount ${rij.gebruikersnaam} verwijderd`, door);
      return ok(`${rij.gebruikersnaam} is verwijderd.`);
    }
    if ((actie === "admin" || actie === "beheerder") && rij.status !== "goedgekeurd") {
      return fout("Keur het account eerst goed.");
    }
    const wijziging = {
      goedkeuren: { status: "goedgekeurd", ...beoordeeld },
      weigeren: { status: "geweigerd", rol: "beheerder", ...beoordeeld },
      admin: { rol: "admin" },
      beheerder: { rol: "beheerder" },
    }[actie];
    await schrijf(db().from("dashboard_gebruikers").update(wijziging).eq("user_id", id));
    const omschrijving = {
      goedkeuren: "goedgekeurd", weigeren: "geweigerd / toegang ingetrokken",
      admin: "admin gemaakt", beheerder: "teruggezet naar beheerder",
    }[actie];
    await log(`Dashboardaccount ${rij.gebruikersnaam} ${omschrijving}`, door);
    return ok(`${rij.gebruikersnaam} is ${omschrijving}.`);
  }, async () => {
    const admin = await vereisAdmin();
    ikZelf = admin.userId;
    return admin.naam;
  });
}
