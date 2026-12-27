import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";

import { discordBevestigt, toonNaam, viaDiscord } from "@/lib/domein/accounts";
import { env } from "@/lib/env";
import { db } from "@/lib/supabase/admin";
import { authClient } from "@/lib/supabase/server";

export type Rol = "beheerder" | "admin";
export type Toegang =
  | { soort: "toegang"; userId: string; naam: string; rol: Rol; eigenaar: boolean }
  | { soort: "wachtend" | "geweigerd" | "geen" };

/**
 * Wie is er ingelogd en mag die erin?
 * `getClaims()` leest het ondertekende token hier al, zodat de toegangslijst tegelijk met de controle bij
 * Supabase Auth (`getUser()`, niet alleen de cookie) opgehaald kan worden. Pas als allebei kloppen, mag je erin.
 * Toegang krijg je via de toegangslijst in DASHBOARD_ADMIN_EMAILS (altijd admin) of
 * via een goedgekeurde aanvraag in `dashboard_gebruikers`. Elk verzoek kijkt opnieuw,
 * dus intrekken werkt direct (een open tabblad kan al opgehaalde pagina's nog hooguit 30 s tonen). Oude Auth-accounts zonder aanvraag komen er niet in.
 *
 * Eigenaar: adressen in DASHBOARD_ADMIN_EMAILS en accounts met `eigenaar = true`. Alleen de
 * eigenaar ziet en wijzigt de AI-instellingen; dat zet je alleen in de database, niet via het dashboard.
 */
export const huidigeToegang = cache(async (): Promise<Toegang> => {
  const supabase = await authClient();
  const { data: token } = await supabase.auth.getClaims();
  const id = token?.claims.sub;
  if (!id) return { soort: "geen" };
  const [{ data, error }, { data: rij }] = await Promise.all([
    supabase.auth.getUser(),
    db().from("dashboard_gebruikers").select("gebruikersnaam,status,rol,eigenaar").eq("user_id", id).maybeSingle(),
  ]);
  const user = data.user;
  const email = user?.email?.toLowerCase();
  if (error || !user || !email || user.id !== id) return { soort: "geen" };
  // Ook wie buiten het dashboard om een wachtwoordaccount maakt (met het adres van een admin) komt er niet in.
  if (!viaDiscord(token.claims.amr, user.app_metadata)) return { soort: "geen" };
  if (env.beheerders.has(email) && discordBevestigt(email, user.identities)) return { soort: "toegang", userId: user.id, naam: email, rol: "admin", eigenaar: true };

  if (!rij) return { soort: "geen" };
  if (rij.status === "wachtend" || rij.status === "geweigerd") return { soort: rij.status };
  return { soort: "toegang", userId: user.id, naam: rij.gebruikersnaam ?? toonNaam(email), rol: rij.rol as Rol,
    eigenaar: rij.eigenaar === true };
});

/** Naam van de ingelogde gebruiker met toegang, of null. */
export async function huidigeBeheerder(): Promise<string | null> {
  const t = await huidigeToegang();
  return t.soort === "toegang" ? t.naam : null;
}

/** Gebruik bovenaan elke pagina en elke server action. Geeft de naam terug (voor het logboek). */
export async function vereisBeheerder(): Promise<string> {
  const naam = await huidigeBeheerder();
  if (!naam) redirect("/login");
  return naam;
}

/** Alleen admins: accounts goedkeuren en rollen beheren. */
export async function vereisAdmin(): Promise<{ userId: string; naam: string }> {
  const t = await huidigeToegang();
  if (t.soort !== "toegang") redirect("/login");
  if (t.rol !== "admin") redirect("/");
  return { userId: t.userId, naam: t.naam };
}

/** Alleen de eigenaar: alle AI-instellingen (limieten, AI aan/uit, AI-opdrachten). */
export async function vereisEigenaar(): Promise<string> {
  const t = await huidigeToegang();
  if (t.soort !== "toegang") redirect("/login");
  if (!t.eigenaar) redirect("/");
  return t.naam;
}

/** Is de ingelogde gebruiker de eigenaar? Voor het menu en de zoekresultaten; afdwingen doet vereisEigenaar. */
export async function isEigenaar(): Promise<boolean> {
  const t = await huidigeToegang();
  return t.soort === "toegang" && t.eigenaar;
}
