"use server";

import { isEigenaar, vereisBeheerder } from "@/lib/auth";
import { rangschik, type ZoekTreffer } from "@/lib/domein/snelzoek";
import { DEFINITIES } from "@/lib/domein/teksten";
import { bevatAlles, normaliseer } from "@/lib/domein/zoek";
import { SOORT_LABELS, STATUS_LABELS, statusNu } from "@/lib/domein/events";
import { db } from "@/lib/supabase/admin";

// Snel zoeken (Ctrl+K) in leden (ook oude namen en Discord-naam), events, bingo's, templates en teksten.
// Alleen lezen; wel eerst de toegang controleren, want de service-role key omzeilt RLS.

const PER_SOORT = 6;
const escape = (s: string) => s.replace(/[%_\\,()]/g, (c) => `\\${c}`);

type AccountRij = { rsn: string; member_id: string; members: { current_rank: string | null; status: string; discord_name: string | null } | null };

export async function zoekOveral(invoer: string): Promise<ZoekTreffer[]> {
  await vereisBeheerder();
  if (typeof invoer !== "string") return [];
  const q = invoer.replace(/\*/g, " ").trim().slice(0, 50);
  if (q.length < 2) return [];
  const patroon = `%${escape(q)}%`;
  const [accounts, perDiscord, oud, events, bingos, templates] = await Promise.all([
    db().from("member_accounts").select("rsn,member_id,members(current_rank,status,discord_name)").ilike("rsn", patroon).limit(PER_SOORT),
    db().from("members").select("id,current_rank,status,discord_name,member_accounts(rsn,is_primary)").ilike("discord_name", patroon).limit(PER_SOORT),
    db().from("rsn_historie").select("member_id,oude_rsn,nieuwe_rsn").ilike("oude_rsn", patroon).limit(PER_SOORT),
    db().from("events").select("id,title,type,metric,status,starts_at,ends_at").ilike("title", patroon).order("starts_at", { ascending: false }).limit(PER_SOORT),
    db().from("bingos").select("id,titel,status").ilike("titel", patroon).order("created_at", { ascending: false }).limit(PER_SOORT),
    db().from("bericht_templates").select("id,naam,soort").ilike("naam", patroon).limit(PER_SOORT),
  ]);

  for (const res of [accounts, perDiscord, oud, events, bingos, templates]) {
    if (res.error) console.error("Zoeken mislukt:", res.error.message);
  }

  const treffers: ZoekTreffer[] = [];
  const gezien = new Set<string>();
  const lid = (id: string, titel: string, uitleg: string, extra: string[] = []) => {
    if (gezien.has(id)) return;
    gezien.add(id);
    treffers.push({ soort: "lid", titel, uitleg, href: `/leden?lid=${id}`, extra });
  };
  for (const a of (accounts.data ?? []) as unknown as AccountRij[]) {
    const m = a.members;
    lid(a.member_id, a.rsn, [m?.current_rank, m?.status === "verlaten" ? "vertrokken" : null, m?.discord_name].filter(Boolean).join(" · "));
  }
  type DiscordRij = { id: string; current_rank: string | null; discord_name: string | null; member_accounts: { rsn: string; is_primary: boolean }[] };
  for (const m of (perDiscord.data ?? []) as DiscordRij[]) {
    const rsn = (m.member_accounts.find((x) => x.is_primary) ?? m.member_accounts[0])?.rsn ?? m.discord_name ?? "Lid";
    lid(m.id, rsn, `Discord: ${m.discord_name ?? "?"}`, [m.discord_name ?? ""]);
  }
  for (const n of (oud.data ?? []) as { member_id: string; oude_rsn: string; nieuwe_rsn: string }[]) {
    lid(n.member_id, n.nieuwe_rsn, `was ${n.oude_rsn}`, [n.oude_rsn]);
  }
  for (const e of (events.data ?? []) as (Parameters<typeof statusNu>[0] & { id: string; title: string })[]) {
    treffers.push({ soort: "event", titel: e.title, uitleg: `${SOORT_LABELS[e.type] ?? e.type} · ${STATUS_LABELS[statusNu(e)] ?? e.status}`, href: `/events/${e.id}` });
  }
  for (const b of (bingos.data ?? []) as { id: string; titel: string; status: string }[]) {
    treffers.push({ soort: "bingo", titel: b.titel, uitleg: `Bingo · ${b.status}`, href: `/bingo/${b.id}` });
  }
  for (const t of (templates.data ?? []) as { id: string; naam: string; soort: string }[]) {
    treffers.push({ soort: "template", titel: t.naam, uitleg: `Template · ${t.soort}`, href: `/berichten?tab=templates&template=${t.id}` });
  }
  const woorden = normaliseer(q).split(" ");
  const eigenaar = await isEigenaar(); // AI-opdrachten alleen voor de eigenaar
  for (const d of DEFINITIES.filter((d) => (eigenaar || d.groep !== "ai") && bevatAlles(woorden, [d.titel, d.key])).slice(0, PER_SOORT)) {
    treffers.push({ soort: "tekst", titel: d.titel, uitleg: d.groep === "ai" ? "AI-opdracht" : "Vaste tekst",
      href: d.groep === "ai" ? `/ai?${new URLSearchParams({ tab: "opdrachten", q: d.titel })}` : `/teksten?${new URLSearchParams({ q: d.titel })}` });
  }
  return rangschik(treffers, q);
}
