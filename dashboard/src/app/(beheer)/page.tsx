import type { Metadata } from "next";
import Link from "next/link";

import { AandachtLijst, TaakKnop } from "@/components/Aandacht";
import { Badge, Kaart, Kerncijfer, PaginaKop } from "@/components/ui";
import { laadAandacht } from "@/lib/aandacht-laden";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { STATUS_LABELS } from "@/lib/domein/events";
import { metricLabel } from "@/lib/domein/osrs";
import { volgendeRankup } from "@/lib/domein/ranks";
import { geleden, plusDagen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Overzicht" };

const SOORTEN: Record<string, string> = {
  rank_up: "Rank-up", level_99: "99", max: "Max", welkom: "Welkom", event_aankondiging: "Event aangekondigd",
  event_start: "Event gestart", event_dagelijkse_update: "Tussenstand", event_herinnering_start: "Herinnering start",
  event_herinnering_einde: "Herinnering einde", event_einde: "Uitslag",
};

function begroeting(nu = new Date()): string {
  const uur = Number(new Intl.DateTimeFormat("nl-NL", { hour: "numeric", timeZone: "Europe/Amsterdam" }).format(nu));
  return uur < 6 ? "Goedenacht" : uur < 12 ? "Goedemorgen" : uur < 18 ? "Goedemiddag" : "Goedenavond";
}

/** Een klein statuslabel in de kop: bolletje + tekst. */
function Status({ kleur, children }: { kleur: "groen" | "rood" | "geel"; children: React.ReactNode }) {
  const stip = { groen: "bg-emerald-400", rood: "bg-rose-500", geel: "bg-amber-400" }[kleur];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-paneel-rand bg-paneel px-2.5 py-1 text-xs text-slate-300">
      <span aria-hidden className={`h-2 w-2 rounded-full ${stip}`} />{children}
    </span>
  );
}

export default async function OverzichtPagina() {
  const naam = await vereisBeheerder();
  const toegang = await huidigeToegang();
  const admin = toegang.soort === "toegang" && toegang.rol === "admin";
  const [{ punten, inst, leden, tiers, komendeEvents, teLaat, online }, meldingen] = await Promise.all([
    laadAandacht(admin), data.recenteMeldingen(8),
  ]);

  const actief = leden.filter((l) => l.status === "actief");
  const koppelen = leden.filter((l) => l.status === "koppeling_nodig").length;
  const vandaag = vandaagLokaal();
  const grens = plusDagen(vandaag, 14);
  const binnenkort = leden
    .filter((l) => l.status !== "verlaten")
    .flatMap((l) => {
      const r = volgendeRankup(l, tiers);
      return r && r.datum > vandaag && r.datum <= grens ? [{ ...r, lid: l }] : [];
    })
    .sort((a, b) => a.datum.localeCompare(b.datum));
  const laatsteSync = inst.last_wom_sync as string | null;
  const testmodus = inst.test_mode !== false;

  return (
    <>
      <PaginaKop titel={`${begroeting()}, ${naam}`}>
        <div className="flex flex-wrap gap-2">
          <Status kleur={online ? "groen" : "rood"}>Bot {online ? "online" : "offline"}</Status>
          <Status kleur={laatsteSync ? "groen" : "geel"}>Sync {laatsteSync ? geleden(laatsteSync) : "nog nooit"}</Status>
          {testmodus && <Status kleur="geel">Testmodus</Status>}
        </div>
      </PaginaKop>

      {/* 1. Wat moet er nu gebeuren, en wat kan ik meteen doen? */}
      <div className="mb-6 grid items-start gap-6 lg:grid-cols-3">
        <Kaart titel={punten.length ? `Nu nodig (${punten.length})` : "Nu nodig"} className="lg:col-span-2">
          <AandachtLijst punten={punten} botOnline={online} />
        </Kaart>

        <Kaart titel="Snelle acties">
          <div className="grid gap-3">
            <Link href="/events"
              className="rounded-md bg-goud px-4 py-2 text-center text-sm font-medium text-black hover:bg-goud-licht">
              + Nieuw event
            </Link>
            <form action="/leden" className="flex gap-2">
              <input name="q" placeholder="Lid zoeken (RSN of Discord)" aria-label="Lid zoeken" className="veld" />
              <button className="rounded-md border border-paneel-rand px-3 text-sm hover:border-goud" aria-label="Zoeken">🔍</button>
            </form>
            <div className="grid grid-cols-3 gap-2 [&_button]:w-full [&_button]:whitespace-nowrap [&_button]:px-2">
              <TaakKnop taak="wom_sync" label="WOM-sync" uit={!online} />
              <TaakKnop taak="rankcheck" label="Rank-check" uit={!online} />
              <TaakKnop taak="test_bericht" label="Testbericht" uit={!online} />
            </div>
            {!online && <p className="text-xs text-amber-300">De bot is offline; taken kunnen pas als hij weer draait.</p>}
          </div>
        </Kaart>
      </div>

      {/* 2. De clan in cijfers */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Kerncijfer label="Actieve leden" waarde={actief.length}
          toelichting={`${actief.filter((l) => l.discord_id).length} met Discord`} />
        <Kerncijfer label="Nog koppelen" waarde={koppelen} toelichting="RSN zonder Discord-account" />
        <Kerncijfer label="Events" waarde={komendeEvents.length} toelichting="gepland of bezig" />
        <Kerncijfer label="Rank-ups te laat" waarde={teLaat.length}
          toelichting={binnenkort.length ? `${binnenkort.length} komende 14 dagen` : "geen in de komende 14 dagen"} />
      </div>

      {/* 3. Wat staat er op de planning, en wat gebeurde er? */}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Kaart titel="Events" actie={<Link href="/events" className="text-sm text-slate-400 hover:text-white">Alle events →</Link>}>
          {komendeEvents.length ? (
            <ul className="divide-y divide-paneel-rand/60">
              {komendeEvents.slice(0, 5).map((e) => {
                const loopt = e.loopt;
                return (
                  <li key={e.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-white">
                        <span className="mr-1.5 text-xs text-slate-500">{e.type}</span>{e.title}
                      </div>
                      <div className="text-xs text-slate-400">
                        {metricLabel(e.metric)} · {loopt ? `eindigt ${toonTijd(e.ends_at, "kort")}` : `start ${toonTijd(e.starts_at, "kort")}`}
                      </div>
                    </div>
                    <Badge soort={loopt ? "goed" : "neutraal"}>{loopt ? STATUS_LABELS.actief : STATUS_LABELS.gepland}</Badge>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-slate-400">
              Geen events gepland. <Link href="/events" className="text-goud-licht hover:underline">Plan een BOTW of SOTW</Link>.
            </p>
          )}
        </Kaart>

        <Kaart titel="Recent gepost door de bot"
          actie={<Link href="/logboek" className="text-sm text-slate-400 hover:text-white">Logboek →</Link>}>
          {meldingen.length ? (
            <ul className="divide-y divide-paneel-rand/60 text-sm">
              {meldingen.map((m) => (
                <li key={m.dedupe_key} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <span>
                    {m.dedupe_key.startsWith("test:") && <span title="Testmodus">🧪 </span>}
                    {SOORTEN[m.kind] ?? m.kind}
                    {!!(m.payload?.rsn || m.payload?.naar) && (
                      <span className="text-slate-400"> · {String(m.payload?.rsn ?? m.payload?.naar)}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">{geleden(m.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-400">De bot heeft nog niets gepost.</p>
          )}
        </Kaart>

        {(teLaat.length > 0 || binnenkort.length > 0) && (
          <Kaart titel="Rank-ups" className="xl:col-span-2"
            actie={<Link href="/leden" className="text-sm text-slate-400 hover:text-white">Alle leden →</Link>}>
            <div className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
              {[...teLaat.map((l) => ({ lid: l, r: volgendeRankup(l, tiers)!, laat: true })),
                ...binnenkort.map((b) => ({ lid: b.lid, r: b, laat: false }))].slice(0, 12).map(({ lid, r, laat }) => (
                <Link key={lid.id} href={`/leden?q=${encodeURIComponent(lid.rsn ?? "")}&bewerk=${lid.id}`}
                  className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 hover:bg-white/5">
                  <span className="min-w-0 truncate">
                    <span className="font-medium text-white">{lid.rsn ?? "?"}</span>
                    <span className="text-slate-400"> · {lid.current_rank} → {r.rank}</span>
                  </span>
                  {laat ? <Badge soort="waarschuwing">te laat</Badge>
                    : <span className="shrink-0 text-xs text-slate-500">{toonTijd(`${r.datum}T12:00:00Z`, "datum")}</span>}
                </Link>
              ))}
            </div>
          </Kaart>
        )}
      </div>
    </>
  );
}
