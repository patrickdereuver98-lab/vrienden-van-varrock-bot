"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { huidigeToegang, vereisAdmin } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { authClient } from "@/lib/supabase/server";

// Inloggen (alleen met Discord) en het beheer van dashboardaccounts.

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
