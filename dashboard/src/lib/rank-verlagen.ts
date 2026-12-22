import "server-only";

import { schrijf } from "@/lib/actie-hulp";
import { naVerlaging, type RankTier } from "@/lib/domein/ranks";
import { db } from "@/lib/supabase/admin";

/**
 * Na een verlaging: de "al gemeld"-regels boven de nieuwe rank bijwerken (zie `naVerlaging`), en nooit
 * een felicitatie-DM om een verlaging. Geeft terug of het lid de dagen al heeft voor een hogere rank.
 */
export async function ruimNaVerlaging(lidId: string, tiers: RankTier[], nieuw: string, dagen: number | null) {
  const { wissen, bezet } = naVerlaging(lidId, tiers, nieuw, dagen);
  if (wissen.length) await schrijf(db().from("announcements_log").delete().in("dedupe_key", wissen));
  const rijen = [
    ...bezet.map((dedupe_key) => ({ kind: "rank_up", dedupe_key, member_id: lidId, posted: false })),
    { kind: "dm", dedupe_key: `dm:rank:${lidId}:${nieuw}`, member_id: lidId, posted: false },
  ];
  await schrijf(db().from("announcements_log").upsert(rijen, { onConflict: "dedupe_key", ignoreDuplicates: true }));
  return bezet.length > 0;
}
