import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";

import { toonNaam } from "@/lib/domein/accounts";
import { env } from "@/lib/env";
import { db } from "@/lib/supabase/admin";
import { authClient } from "@/lib/supabase/server";

export type Rol = "beheerder" | "admin";
export type Toegang =
  | { soort: "toegang"; userId: string; naam: string; rol: Rol }
  | { soort: "wachtend" | "geweigerd" | "geen" };

/**
 * Wie is er ingelogd en mag die erin?
 * `getUser()` controleert de sessie bij Supabase Auth (niet alleen de cookie).
 * Toegang krijg je via de toegangslijst in DASHBOARD_ADMIN_EMAILS (altijd admin) of
 * via een goedgekeurde aanvraag in `dashboard_gebruikers`. Elk verzoek kijkt opnieuw,
 * dus intrekken werkt direct. Oude Auth-accounts zonder aanvraag komen er niet in.
 */
export const huidigeToegang = cache(async (): Promise<Toegang> => {
  const supabase = await authClient();
  const { data, error } = await supabase.auth.getUser();
  const user = data.user;
  const email = user?.email?.toLowerCase();
  if (error || !user || !email) return { soort: "geen" };
  if (env.beheerders.has(email)) return { soort: "toegang", userId: user.id, naam: email, rol: "admin" };

  const { data: rij } = await db().from("dashboard_gebruikers")
    .select("gebruikersnaam,status,rol").eq("user_id", user.id).maybeSingle();
  if (!rij) return { soort: "geen" };
  if (rij.status === "wachtend" || rij.status === "geweigerd") return { soort: rij.status };
  return { soort: "toegang", userId: user.id, naam: rij.gebruikersnaam ?? toonNaam(email), rol: rij.rol as Rol };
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
