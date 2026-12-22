import { ArrowUp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AandachtLijst } from "@/components/Aandacht";
import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { SoortIcoon, soortNaam } from "@/components/SoortIcoon";
import { StatusLabel } from "@/components/StatusLabel";
import { Badge, Kaart, KaartLink, PaginaKop } from "@/components/ui";
import { laadAandacht } from "@/lib/aandacht-laden";
import { vinkRankupsAf } from "@/lib/acties-rankups";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { eenheid, liveStandUit } from "@/lib/domein/events";
import { volgendeRankup } from "@/lib/domein/ranks";
import { mutatieLijst, telMutaties, type Mutatie } from "@/lib/domein/statistiek";
import { uitslag } from "@/lib/domein/templates";
import { geleden, plusDagen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Overzicht" };

// Het overzicht is een startpunt, geen rapport: wat wacht er op je, wat veranderde er, welke rank-ups
// moeten nog en wat loopt er nu? Aanmaken en zoeken doe je in de balk; de rest staat op de eigen pagina's.

const MAX_RANKUPS = 5;
const RIJ = "flex items-center gap-4 px-5 py-3.5 sm:px-6";
/** Lijst die het hele vlak van een Kaart vult. */
const LIJST = "-m-5 divide-y divide-paneel-rand sm:-m-6";

function begroeting(nu = new Date()): string {
  const uur = Number(new Intl.DateTimeFormat("nl-NL", { hour: "numeric", timeZone: "Europe/Amsterdam" }).format(nu));
  return uur < 6 ? "Goedenacht" : uur < 12 ? "Goedemorgen" : uur < 18 ? "Goedemiddag" : "Goedenavond";
}

type Lopend = { sleutel: string; soort: string; href: string; titel: string; stand: string; tijd: string };

/** Alles wat nu loopt of eraan komt in één lijst: bingo, events en open stemmingen. */
function lopendeZaken(
  bingo: data.BingoKort | null,
  events: Awaited<ReturnType<typeof laadAandacht>>["komendeEvents"],
  berichten: Awaited<ReturnType<typeof data.verzondenBerichten>>,
): Lopend[] {
  const uit: Lopend[] = [];
  if (bingo) {
    uit.push({
      sleutel: "bingo", soort: "BINGO", href: `/bingo/${bingo.id}`, titel: bingo.titel, tijd: "loopt",
      stand: bingo.koploper
        ? `${bingo.koploper} staat voor, ${bingo.vakjes} van ${bingo.totaal} vakjes`
        : `${bingo.teams} team${bingo.teams === 1 ? "" : "s"}, nog geen vakjes af`,
    });
  }
  for (const e of [...events].sort((a, b) => Number(b.loopt) - Number(a.loopt))) {
    const eerste = e.loopt && e.type !== "DROP" ? liveStandUit(e.live_stand)?.regels[0] : undefined;
    uit.push({
      sleutel: e.id, soort: e.type, href: `/events/${e.id}`, titel: e.title,
      stand: eerste ? `${eerste.rsn} eerste, ${eerste.gained.toLocaleString("nl-NL")} ${eenheid(e.type, e.metric)}` : soortNaam(e.type),
      tijd: e.loopt ? `tot ${toonTijd(e.ends_at, "kort")}` : `start ${toonTijd(e.starts_at, "kort")}`,
    });
  }
  // Een stemming loopt tot de uitslag eronder staat; ouder dan twee weken is hij vergeten, niet lopend.
  const grens = plusDagen(vandaagLokaal(), -14);
  for (const b of berichten) {
    if (!b.message_id || !b.opties?.length || b.uitslag_op || b.created_at.slice(0, 10) < grens) continue;
    const u = uitslag(b);
    uit.push({
      sleutel: b.id, soort: "STEM", href: "/events/stemmen", titel: b.titel,
      stand: u ? `${u.totaal} ${u.totaal === 1 ? "stem" : "stemmen"} geteld` : "nog niet geteld", tijd: "uitslag open",
    });
  }
  return uit;
}

/** Eén regel in de Clan-kaart: wie, erbij of weg, en wanneer. */
function MutatieRegel({ m }: { m: Mutatie }) {
  const erbij = m.soort === "erbij";
  return (
    <li className="flex items-center justify-between gap-3 py-1.5">
      <span className="flex min-w-0 items-center gap-2">
        <span aria-hidden className={`w-3 shrink-0 text-center font-semibold ${erbij ? "text-goed" : "text-fout"}`}>{erbij ? "+" : "−"}</span>
        {m.id
          ? <Link href={`/leden?lid=${m.id}`} className="truncate font-medium hover:text-merk hover:underline">{m.rsn}</Link>
          : <span className="truncate font-medium">{m.rsn}</span>}
        <span className="shrink-0 text-hulp text-tekst-3">{erbij ? (m.terug ? "terug" : "nieuw") : "weg"}</span>
      </span>
      <span className="shrink-0 text-hulp text-tekst-3">{toonTijd(m.op, "kort")}</span>
    </li>
  );
}

const MUTATIES_ZICHTBAAR = 6;
const MUTATIE_LIJST = "grid gap-x-8 text-sm sm:grid-cols-2 lg:grid-cols-3";

export default async function OverzichtPagina() {
  const naam = await vereisBeheerder();
  const toegang = await huidigeToegang();
  const admin = toegang.soort === "toegang" && toegang.rol === "admin";
  const [{ punten, inst, leden, tiers, komendeEvents, online }, rankups, syncs, bingo, wijzigingen, berichten] = await Promise.all([
    laadAandacht(admin), data.rankupMeldingen().catch(() => ({ open: [], afgevinkt: [] })),
    data.ledenSyncs(30).catch(() => null),
    data.lopendeBingo().catch(() => null),
    data.laatsteWijzigingen().catch(() => null),
    data.verzondenBerichten().catch(() => []),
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
  // Testmodus staat als label in de kop en rank-ups hebben hun eigen blok; in de lijst zouden ze dubbel staan.
  const nodig = punten.filter((p) => p.id !== "test" && p.id !== "afvinken");
  const lopend = lopendeZaken(bingo, komendeEvents, berichten);

  return (
    <>
      <PaginaKop titel={`${begroeting()}, ${naam}`}>
        <Suspense fallback={<Badge>Status laden…</Badge>}><StatusLabel /></Suspense>
        {inst.test_mode !== false && <Link href="/instellingen" className="rounded-full"><Badge soort="waarschuwing">Testmodus</Badge></Link>}
        <Link href="/leden" className="text-sm text-kop-tekst hover:text-white">
          {inClan.length} leden
        </Link>
      </PaginaKop>

      <div className="grid gap-x-8 gap-y-9 lg:grid-cols-6">
        <Kaart titel={nodig.length ? `Te doen (${nodig.length})` : "Te doen"} className="lg:col-span-4">
          <AandachtLijst punten={nodig} botOnline={online} />
        </Kaart>

        <Kaart titel="Laatst gewijzigd" className="lg:col-span-2" actie={<KaartLink href="/logboek">Logboek</KaartLink>}>
          {wijzigingen?.length ? (
            <ul className="space-y-4">
              {wijzigingen.map((w) => (
                <li key={w.id}>
                  <Link href={`/logboek?${new URLSearchParams({ wie: w.door ?? "", regel: String(w.id) })}#regel-${w.id}`} className="group block">
                    <span className="line-clamp-2 break-words text-sm font-semibold group-hover:text-merk group-hover:underline">{w.bericht}</span>
                    <span className="block text-hulp text-tekst-3">{w.door}, {geleden(w.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-tekst-3">{wijzigingen ? "Nog niets gewijzigd." : "Wijzigingen zijn nu niet te laden."}</p>
          )}
        </Kaart>

        <Kaart titel={rankups.open.length ? `Rank-ups (${rankups.open.length})` : "Rank-ups"} className="lg:col-span-3"
          actie={<KaartLink href="/rankups">Alle rank-ups</KaartLink>}>
          <ul className={LIJST}>
            {rankups.open.slice(0, MAX_RANKUPS).map((m) => (
              <li key={m.id} className={RIJ}>
                <div className="min-w-0 flex-1 sm:grid sm:grid-cols-2 sm:items-center sm:gap-4">
                  {m.member_id
                    ? <Link href={`/leden?lid=${m.member_id}`} className="block truncate font-semibold hover:text-merk hover:underline">{m.rsn ?? "Onbekend lid"}</Link>
                    : <span className="block truncate font-semibold">{m.rsn ?? "Onbekend lid"}</span>}
                  <span className="flex min-w-0 items-center gap-1.5 text-sm">
                    <span className="truncate text-tekst-3">{m.van ?? "?"}</span>
                    <ArrowUp aria-hidden className="size-4 shrink-0" /><span className="sr-only">wordt</span>
                    <span className="truncate font-semibold">{m.naar ?? "?"}</span>
                  </span>
                </div>
                <ActieFormulier actie={vinkRankupsAf} stil className="shrink-0">
                  <input type="hidden" name="ids" value={m.id} />
                  <Knop variant="secundair" klein>Afvinken<span className="sr-only">: {m.rsn ?? "onbekend lid"}</span></Knop>
                </ActieFormulier>
              </li>
            ))}
            {!rankups.open.length && <li className={`${RIJ} text-sm text-tekst-3`}>Niets af te vinken.</li>}
            <li className={`${RIJ} text-sm text-tekst-3`}>
              {rankups.open.length > MAX_RANKUPS && `En nog ${rankups.open.length - MAX_RANKUPS} af te vinken. `}
              Binnenkort: {binnenkort} {binnenkort === 1 ? "lid" : "leden"} in de komende 14 dagen.
            </li>
          </ul>
        </Kaart>

        <Kaart titel="Nu bezig" className="lg:col-span-3" actie={<KaartLink href="/events">Alle events</KaartLink>}>
          <ul className={LIJST}>
            {lopend.slice(0, 6).map((l) => (
              <li key={l.sleutel}>
                <Link href={l.href} className={`${RIJ} group`}>
                  <SoortIcoon soort={l.soort} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold group-hover:text-merk group-hover:underline">{l.titel}</span>
                    <span className="block truncate text-hulp text-tekst-3">{l.stand}</span>
                  </span>
                  <span className="shrink-0 text-hulp text-tekst-3">{l.tijd}</span>
                </Link>
              </li>
            ))}
            {!lopend.length && <li className={`${RIJ} text-sm text-tekst-3`}>Er loopt nu niets en er is niets gepland.</li>}
          </ul>
        </Kaart>

        <Kaart titel="Erbij en weg" className="lg:col-span-6" actie={<KaartLink href="/leden">Alle leden</KaartLink>}
          uitleg={`${inClan.length} leden, ${gekoppeld} op Discord. ${mutaties30 && mutaties7
            ? `In 30 dagen +${mutaties30.erbij} en −${mutaties30.weg}, deze week +${mutaties7.erbij} en −${mutaties7.weg}.`
            : "Erbij en weg is nu niet te laden."}`}>
          {mutaties.length > 0 ? (
            <ul aria-label="Wie erbij en wie weg" className={MUTATIE_LIJST}>
              {mutaties.slice(0, MUTATIES_ZICHTBAAR).map((m) => <MutatieRegel key={`${m.op}-${m.soort}-${m.rsn}`} m={m} />)}
            </ul>
          ) : (
            <p className="text-sm text-tekst-3">Nog geen namen bekend. Wie erbij komt of weggaat, verschijnt hier na de volgende sync.</p>
          )}
          {mutaties.length > MUTATIES_ZICHTBAAR && (
            <details className="mt-1 text-sm">
              <summary className="cursor-pointer py-1.5 text-merk hover:underline">Nog {mutaties.length - MUTATIES_ZICHTBAAR} tonen</summary>
              <ul className={MUTATIE_LIJST}>
                {mutaties.slice(MUTATIES_ZICHTBAAR).map((m) => <MutatieRegel key={`${m.op}-${m.soort}-${m.rsn}`} m={m} />)}
              </ul>
            </details>
          )}
        </Kaart>
      </div>
    </>
  );
}
