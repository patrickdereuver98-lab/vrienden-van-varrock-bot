import "server-only";

import { schrijf } from "@/lib/actie-hulp";
import { hogereMeldingSleutels, type RankTier } from "@/lib/domein/ranks";
import { db } from "@/lib/supabase/admin";

/**
 * Na een verlaging: de "al gemeld"-regels boven de nieuwe rank weg (anders krijgt dit lid die ranks nooit
 * meer en blijft een open rank-up staan), en nooit een felicitatie-DM om een verlaging.
 */
export async function ruimNaVerlaging(lidId: string, tiers: RankTier[], nieuw: string) {
  const sleutels = hogereMeldingSleutels(lidId, tiers, nieuw);
  if (sleutels.length) await schrijf(db().from("announcements_log").delete().in("dedupe_key", sleutels));
  await schrijf(db().from("announcements_log").upsert(
    { kind: "dm", dedupe_key: `dm:rank:${lidId}:${nieuw}`, member_id: lidId, posted: false },
    { onConflict: "dedupe_key", ignoreDuplicates: true },
  ));
}
