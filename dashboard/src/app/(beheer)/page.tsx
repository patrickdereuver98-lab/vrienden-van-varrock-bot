import { CalendarPlus, ChevronRight, Grid3x3, Megaphone, Search, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { AandachtLijst } from "@/components/Aandacht";
import { StatusVak, StatusVakLaden } from "@/components/StatusVak";
import { Badge, Kaart, KaartLink } from "@/components/ui";
import { laadAandacht } from "@/lib/aandacht-laden";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { STATUS_LABELS, doelVan } from "@/lib/domein/events";
import { volgendeRankup } from "@/lib/domein/ranks";
import { mutatieLijst, telMutaties, type Mutatie } from "@/lib/domein/statistiek";
import { geleden, plusDagen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Overzicht" };

// Het overzicht is een startpunt, geen rapport: wat wacht er op je, en wat wil je snel doen?
// Alles daarbuiten (logboek, grafieken, lange lijsten) staat op de eigen pagina's.

function begroeting(nu = new Date()): string {
  const uur = Number(new Intl.DateTimeFormat("nl-NL", { hour: "numeric", timeZone: "Europe/Amsterdam" }).format(nu));
  return uur < 6 ? "Goedenacht" : uur < 12 ? "Goedemorgen" : uur < 18 ? "Goedemiddag" : "Goedenavond";
}

/** Eén tegel in "Snel aanmaken": icoon, wat je maakt, en waar het heen gaat. */
function Snelkoppeling({ href, icoon: Icoon, titel, uitleg }: { href: string; icoon: LucideIcon; titel: string; uitleg: string }) {
  return (
    <Link href={href}
      className="group flex min-h-16 items-center gap-3 rounded-xl border border-paneel-rand bg-paneel px-4 py-3 transition hover:border-goud/50 hover:bg-paneel-hoog">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-goud/10 text-goud">
        <Icoon aria-hidden className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-white">{titel}</span>
        <span className="block truncate text-hulp text-tekst-3">{uitleg}</span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-tekst-3 transition group-hover:text-goud" />
    </Link>
  );
}

/** Klein kerncijfer in een kaart: getal boven, label eronder. */
function Cijfer({ waarde, label, nadruk }: { waarde: ReactNode; label: string; nadruk?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg bg-paneel-hoog px-3 py-2.5">
      <div className={`text-xl font-semibold tabular-nums ${nadruk ? "text-let-op" : "text-white"}`}>{waarde}</div>
      <div className="truncate text-hulp text-tekst-3">{label}</div>
    </div>
  );
}

/** Eén regel in de Clan-kaart: wie, erbij of weg, en wanneer. */
function MutatieRegel({ m }: { m: Mutatie }) {
  const erbij = m.soort === "erbij";
  return (
    <li className="flex items-center justify-between gap-3 py-1.5">
      <span className="flex min-w-0 items-center gap-2">
        <span aria-hidden className={`w-3 shrink-0 text-center font-semibold ${erbij ? "text-goed" : "text-fout"}`}>{erbij ? "+" : "−"}</span>
        {m.id
          ? <Link href={`/leden?lid=${m.id}`} className="truncate font-medium text-white hover:text-goud-licht hover:underline">{m.rsn}</Link>
          : <span className="truncate font-medium text-white">{m.rsn}</span>}
        <span className="shrink-0 text-hulp text-tekst-3">{erbij ? (m.terug ? "terug" : "nieuw") : "weg"}</span>
      </span>
      <span className="shrink-0 text-hulp text-tekst-3">{toonTijd(m.op, "kort")}</span>
    </li>
  );
}

const MUTATIES_ZICHTBAAR = 5;

export default async function OverzichtPagina() {
  const naam = await vereisBeheerder();
  const toegang = await huidigeToegang();
  const admin = toegang.soort === "toegang" && toegang.rol === "admin";
  const [{ punten, inst, leden, tiers, komendeEvents, teLaat, online, tellers }, rankups, syncs, bingo] = await Promise.all([
    laadAandacht(admin), data.rankupMeldingen().catch(() => ({ open: [], afgevinkt: [] })),
    data.ledenSyncs(30).catch(() => null),
    data.lopendeBingo().catch(() => null),
  ]);

  const vandaag = vandaagLokaal();
  const grens = plusDagen(vandaag, 14);
  const inClan = leden.filter((l) => l.status !== "verlaten");
  const binnenkort = inClan.filter((l) => {
    const d = volgendeRankup(l, tiers)?.datum;
    return d && d > vandaag && d <= grens;
  }).length;
  const gekoppeld = inClan.filter((l) => l.discord_id).length;
  const mutaties30 = syncs && telMutaties(syncs, 30);
  const mutaties7 = syncs && telMutaties(syncs, 7);
  const mutaties = syncs ? mutatieLijst(syncs) : [];
  const laatsteSync = inst.last_wom_sync as string | null;
  const testmodus = inst.test_mode !== false;
  // De testmodus staat al als label in de kop; in de lijst zou hij dubbel staan.
  const nodig = punten.filter((p) => p.id !== "test");

  return (
    <>
      <h1 className="sr-only">Overzicht</h1>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl border border-goud/25 bg-gradient-to-br from-schild to-schild-donker px-5 py-5 sm:px-6">
        <p className="text-2xl font-semibold tracking-tight text-white sm:text-[1.75rem] sm:leading-[2.125rem]">
          {begroeting()}, {naam}
        </p>
        <div className="flex flex-wrap gap-2">
          <Badge soort={online ? "goed" : "fout"}>Bot {online ? "online" : "offline"}</Badge>
          <Badge soort={laatsteSync ? "goed" : "waarschuwing"}>WOM-sync {laatsteSync ? geleden(laatsteSync) : "nog nooit"}</Badge>
          {testmodus && <Badge soort="waarschuwing">Testmodus</Badge>}
        </div>
      </header>

      <div className="grid gap-6">
        {/* 1. Snel iets aanmaken of opzoeken */}
        <section aria-labelledby="snel-titel" className={nodig.length ? "order-2 lg:order-1" : undefined}>
          <h2 id="snel-titel" className="mb-3 text-[0.9375rem] font-semibold text-white">Snel aanmaken</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Snelkoppeling href="/events?nieuw=1" icoon={CalendarPlus} titel="Nieuw event" uitleg="BOTW, SOTW of drop-event" />
            <Snelkoppeling href="/bingo" icoon={Grid3x3} titel="Nieuwe bingo" uitleg="Kaart en teams opzetten" />
            <Snelkoppeling href="/berichten" icoon={Megaphone} titel="Bericht of poll" uitleg="Laten schrijven en versturen" />
            <form action="/leden" role="search" className="flex min-h-16 items-center gap-2 rounded-xl border border-paneel-rand bg-paneel px-3 py-3">
              <label htmlFor="snel-zoek" className="sr-only">Lid zoeken</label>
              <input id="snel-zoek" name="q" placeholder="Zoek een lid" className="veld" />
              <button className="knop-secundair px-3" aria-label="Zoeken"><Search aria-hidden className="size-4" /></button>
            </form>
          </div>
        </section>

        {/* 2. Wat er nu op je wacht, en werken alle koppelingen? */}
        <div className={`grid gap-6 lg:grid-cols-3 ${nodig.length ? "order-1 lg:order-2" : ""}`}>
          <Kaart titel={nodig.length ? `Nu nodig (${nodig.length})` : "Nu nodig"} className="lg:col-span-2">
            <AandachtLijst punten={nodig} botOnline={online} />
          </Kaart>
          <Suspense fallback={<StatusVakLaden />}>
            <StatusVak />
          </Suspense>
        </div>

        {/* 3. Status: rank-ups, events en de clan. Drie compacte kolommen, gelijke hoogte. */}
        <div className="order-3 grid gap-6 lg:grid-cols-3">
          <Kaart titel="Rank-ups" className="flex flex-col"
            actie={<KaartLink href="/rankups">{rankups.open.length ? "Afvinken" : "Alle rank-ups"}</KaartLink>}>
            <div className="mb-3 grid grid-cols-3 gap-2">
              <Cijfer waarde={tellers.afvinken} label="afvinken" nadruk={tellers.afvinken > 0} />
              <Cijfer waarde={teLaat.length} label="te laat" nadruk={teLaat.length > 0} />
              <Cijfer waarde={binnenkort} label="binnenkort" />
            </div>
            {rankups.open.length ? (
              <ul className="divide-y divide-paneel-rand/60 text-sm">
                {rankups.open.slice(0, 3).map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="min-w-0 truncate">
                      {m.member_id
                        ? <Link href={`/leden?lid=${m.member_id}`} className="font-medium text-white hover:text-goud-licht hover:underline">{m.rsn ?? "Onbekend lid"}</Link>
                        : <span className="font-medium text-white">{m.rsn ?? "Onbekend lid"}</span>}
                      <span className="text-tekst-2"> → {m.naar ?? "?"}</span>
                    </span>
                    <span className="shrink-0 text-hulp text-tekst-3">{geleden(m.geplaatst)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-tekst-3">Niets af te vinken.</p>
            )}
          </Kaart>

          <Kaart titel="Events" className="flex flex-col" actie={<KaartLink href="/events">Alle events</KaartLink>}>
            <ul className="divide-y divide-paneel-rand/60">
              {bingo && (
                <li className="py-2 first:pt-0">
                  <Link href={`/bingo/${bingo.id}`} className="group flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge soort="goud">BINGO</Badge>
                        <span className="truncate font-medium text-white group-hover:text-goud-licht">{bingo.titel}</span>
                      </div>
                      <div className="mt-0.5 truncate text-hulp text-tekst-3">
                        {bingo.koploper
                          ? `${bingo.koploper} staat voor · ${bingo.vakjes}/${bingo.totaal} vakjes`
                          : `${bingo.teams} team${bingo.teams === 1 ? "" : "s"} · nog geen vakjes af`}
                      </div>
                    </div>
                    <Badge soort="goed">{STATUS_LABELS.actief}</Badge>
                  </Link>
                </li>
              )}
              {komendeEvents.slice(0, bingo ? 2 : 3).map((e) => (
                <li key={e.id} className="py-2 first:pt-0">
                  <Link href={`/events/${e.id}`} className="group flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge soort="neutraal">{e.type}</Badge>
                        <span className="truncate font-medium text-white group-hover:text-goud-licht">{e.title}</span>
                      </div>
                      <div className="mt-0.5 truncate text-hulp text-tekst-3">
                        {doelVan(e)} · {e.loopt ? `eindigt ${toonTijd(e.ends_at, "kort")}` : `start ${toonTijd(e.starts_at, "kort")}`}
                      </div>
                    </div>
                    <Badge soort={e.loopt ? "goed" : "info"}>{e.loopt ? STATUS_LABELS.actief : STATUS_LABELS.gepland}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
            {!bingo && !komendeEvents.length && <p className="text-sm text-tekst-3">Geen events gepland.</p>}
            {tellers.voorstellen > 0 && (
              <Link href="/events?tab=voorstellen" className="mt-3 text-sm text-goud-licht hover:underline">
                {tellers.voorstellen} {tellers.voorstellen === 1 ? "voorstel" : "voorstellen"} klaar om te bekijken
              </Link>
            )}
          </Kaart>

          <Kaart titel="Clan" className="flex flex-col" actie={<KaartLink href="/leden">Alle leden</KaartLink>}>
            <div className="grid grid-cols-3 gap-2">
              <Cijfer waarde={inClan.length} label="leden" />
              <Cijfer waarde={gekoppeld} label="op Discord" />
              <Cijfer label="erbij / weg"
                waarde={mutaties30
                  ? <><span className="text-goed">+{mutaties30.erbij}</span><span className="text-tekst-3"> / </span><span className={mutaties30.weg ? "text-fout" : undefined}>−{mutaties30.weg}</span></>
                  : "–"} />
            </div>
            <p className="mt-3 text-hulp text-tekst-3">
              {mutaties30 && mutaties7
                ? `Erbij / weg over 30 dagen. Deze week: +${mutaties7.erbij} / −${mutaties7.weg}.`
                : "Erbij / weg is nu niet te laden."}
            </p>
            {mutaties.length > 0 && (
              <ul aria-label="Wie erbij en wie weg" className="mt-2 divide-y divide-paneel-rand/60 text-sm">
                {mutaties.slice(0, MUTATIES_ZICHTBAAR).map((m) => <MutatieRegel key={`${m.op}-${m.soort}-${m.rsn}`} m={m} />)}
              </ul>
            )}
            {mutaties.length > MUTATIES_ZICHTBAAR && (
              <details className="mt-1 text-sm">
                <summary className="cursor-pointer py-1.5 text-goud-licht hover:underline">Nog {mutaties.length - MUTATIES_ZICHTBAAR} tonen</summary>
                <ul className="divide-y divide-paneel-rand/60">
                  {mutaties.slice(MUTATIES_ZICHTBAAR).map((m) => <MutatieRegel key={`${m.op}-${m.soort}-${m.rsn}`} m={m} />)}
                </ul>
              </details>
            )}
          </Kaart>
        </div>
      </div>
    </>
  );
}
