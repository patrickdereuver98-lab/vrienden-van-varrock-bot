import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";

import { env } from "@/lib/env";
import { authClient } from "@/lib/supabase/server";

/**
 * E-mailadres van de ingelogde beheerder, of null.
 * `getUser()` controleert de sessie bij Supabase Auth (niet alleen de cookie), en het
 * adres moet op de toegangslijst staan: de database bevat ook accounts van een andere app.
 */
export const huidigeBeheerder = cache(async (): Promise<string | null> => {
  const supabase = await authClient();
  const { data, error } = await supabase.auth.getUser();
  const email = data.user?.email?.toLowerCase();
  if (error || !email || !env.beheerders.has(email)) return null;
  return email;
});

/** Gebruik bovenaan elke pagina en elke server action. */
export async function vereisBeheerder(): Promise<string> {
  const email = await huidigeBeheerder();
  if (!email) redirect("/login");
  return email;
}
