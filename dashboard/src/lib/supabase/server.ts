import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { SESSIE_COOKIE } from "@/lib/domein/beveiliging";
import { env } from "@/lib/env";

/** Supabase-client met de sessie van de ingelogde gebruiker (alleen voor Auth). */
export async function authClient() {
  const cookieStore = await cookies();
  return createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookieOptions: SESSIE_COOKIE,
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (lijst) => {
        try {
          lijst.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Vanuit een Server Component mag je geen cookies zetten; de proxy ververst de sessie.
        }
      },
    },
  });
}
