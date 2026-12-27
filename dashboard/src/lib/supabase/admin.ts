import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { env } from "@/lib/env";

let client: SupabaseClient | null = null;

/**
 * Client met de service-role key. Omzeilt RLS, dus alleen gebruiken ná `vereisBeheerder()`.
 * Enige uitzondering: `openbaar()` in data.ts, voor de website.
 * Dankzij "server-only" kan deze module nooit in de browserbundel belanden.
 */
export function db(): SupabaseClient {
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
