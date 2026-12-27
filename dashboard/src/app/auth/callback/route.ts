import { NextResponse, type NextRequest } from "next/server";

import { log } from "@/lib/actie-hulp";
import { huidigeToegang } from "@/lib/auth";
import { MAX_WACHTENDE_AANVRAGEN, naamUitDiscord, vrijeNaam } from "@/lib/domein/accounts";
import { db } from "@/lib/supabase/admin";
import { authClient } from "@/lib/supabase/server";

// Terugkomst van "Inloggen met Discord". Nieuwe Discord-gebruikers komen als aanvraag
// in de wachtrij; alleen goedgekeurde accounts gaan door naar het dashboard.
export async function GET(request: NextRequest) {
  const naarLogin = (melding: string) => NextResponse.redirect(new URL(`/login?melding=${melding}`, request.url));
  const code = request.nextUrl.searchParams.get("code");
  if (!code) return naarLogin("mislukt");

  const supabase = await authClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  const user = data.user;
  if (error || !user) return naarLogin("mislukt");

  if (user.app_metadata?.provider === "discord") {
    const { data: rij } = await db().from("dashboard_gebruikers").select("user_id").eq("user_id", user.id).maybeSingle();
    // Vol = geen nieuwe aanvragen meer, zodat niemand de wachtrij kan volspammen.
    const { count } = rij ? { count: 0 } : await db().from("dashboard_gebruikers")
      .select("user_id", { count: "exact", head: true }).eq("status", "wachtend");
    if (!rij && (count ?? 0) < MAX_WACHTENDE_AANVRAGEN) {
      const basis = naamUitDiscord(user.user_metadata);
      const { data: bezet } = await db().from("dashboard_gebruikers").select("gebruikersnaam").like("gebruikersnaam", `${basis}%`);
      const naam = vrijeNaam(basis, new Set((bezet ?? []).map((r) => r.gebruikersnaam)));
      const discordId = typeof user.user_metadata?.provider_id === "string" ? user.user_metadata.provider_id : null;
      const { error: fout } = await db().from("dashboard_gebruikers")
        .insert({ user_id: user.id, gebruikersnaam: naam, methode: "discord", discord_id: discordId });
      if (!fout) {
        await log(`Nieuwe aanvraag voor dashboardtoegang: ${naam} (via Discord)`, naam, "info", { actie: "account.aanvraag" });
      }
    }
  }

  const toegang = await huidigeToegang();
  if (toegang.soort === "toegang") {
    await log("Ingelogd met Discord", toegang.naam, "info", { actie: "inloggen" });
    return NextResponse.redirect(new URL("/", request.url));
  }
  await supabase.auth.signOut();
  return naarLogin(toegang.soort);
}
