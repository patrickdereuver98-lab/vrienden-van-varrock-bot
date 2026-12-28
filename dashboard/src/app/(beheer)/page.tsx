import { ArrowUp } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { AandachtLijst } from "@/components/Aandacht";
import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { SoortIcoon, soortNaam } from "@/components/SoortIcoon";
import { StatusLabel } from "@/components/StatusLabel";
import { LidZoekKnop } from "@/components/Zoekpalet";
import { Badge, Kaart, KaartLink, PaginaKop } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import { laadAandacht } from "@/lib/aandacht-laden";
import { vinkRankupsAf, zetRankupTerug } from "@/lib/acties-rankups";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { eenheid, liveStandUit } from "@/lib/domein/events";
import { volgendeRankup, WOM_DOOR } from "@/lib/domein/ranks";
import { mutatieLijst, mutatiesPerMaand, telMutaties, type Mutatie } from "@/lib/domein/statistiek";
import { uitslag } from "@/lib/domein/templates";
import { geleden, plusDagen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Overzicht" };

// Het overzicht is een startpunt, geen rapport: wat wacht er op je, wat veranderde er, welke rank-ups
// moeten nog en wat loopt er nu? Aanmaken en zoeken doe je in de balk; de rest staat op de eigen pagina's.

const RIJ = "compact flex min-h-11 items-center gap-3 px-5 py-1";
const LIJST = "divide-y divide-paneel-rand";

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
    if (!b.message_id || !b.opties?.length || b.uitslag_op || b.afgesloten_op || b.created_at.slice(0, 10) < grens) continue;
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
    <li className="flex min-h-8 items-center justify-between gap-3 px-5 text-sm max-sm:min-h-10">
      <span className="flex min-w-0 items-center gap-2">
        <span aria-hidden className={`w-3 shrink-0 text-center font-semibold ${erbij ? "text-goed" : "text-fout"}`}>{erbij ? "+" : "−"}</span>
        {m.id
          ? <SnelLink href={`/leden?lid=${m.id}`} className="raak truncate font-medium hover:text-merk hover:underline">{m.rsn}</SnelLink>
          : <span className="truncate font-medium">{m.rsn}</span>}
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
  const [{ punten, inst, leden, tiers, komendeEvents, online }, rankups, syncs, bingo, wijzigingen, berichten] = await Promise.all([
    laadAandacht(admin), data.rankupMeldingen().catch(() => ({ open: [], afgevinkt: [] })),
    data.ledenSyncs(92).catch(() => null),
    data.lopendeBingo().catch(() => null),
    data.laatsteWijzigingen().catch(() => null),
    data.verzondenBerichten().catch(() => []),
  ]);

  const vandaag = vandaagLokaal();
  const grens = plusDagen(vandaag, 14);
  const inClan = leden.filter((l) => l.status !== "verlaten");
  const aankomend = inClan.flatMap((l) => {
    const v = volgendeRankup(l, tiers);
    return v && v.datum > vandaag && v.datum <= grens ? [{ id: l.id, rsn: l.rsn, ...v }] : [];
  }).sort((a, b) => a.datum.localeCompare(b.datum));
  const gekoppeld = inClan.filter((l) => l.discord_id).length;
  const mutaties30 = syncs && telMutaties(syncs, 30);
  const mutaties7 = syncs && telMutaties(syncs, 7);
  const alleMutaties = syncs ? mutatieLijst(syncs) : [];
  const maandenTerug = mutatiesPerMaand(syncs ?? [], 3);
  const mutaties = alleMutaties.filter((m) => m.op >= `${plusDagen(vandaag, -30)}`);
  // Testmodus staat als label in de kop en rank-ups hebben hun eigen blok; in de lijst zouden ze dubbel staan.
  const nodig = punten.filter((p) => p.id !== "test" && p.id !== "afvinken");
  // Met een lijstje "Binnenkort" eronder passen er minder rank-ups in het blok.
  const maxRankups = aankomend.length ? 3 : 5;
  // Misklik? De laatste die een mens afvinkte, blijft een kwartier terug te zetten.
  const kwartierTerug = new Date();
  kwartierTerug.setMinutes(kwartierTerug.getMinutes() - 15);
  const netAfgevinkt = rankups.afgevinkt.find((m) => m.afgevinkt_door !== WOM_DOOR && new Date(m.afgevinkt_op!) > kwartierTerug);
  const lopend = lopendeZaken(bingo, komendeEvents, berichten);

  return (
    <>
      <PaginaKop titel={`${begroeting()}, ${naam}`}>
        <Suspense fallback={<Badge>Status laden…</Badge>}><StatusLabel /></Suspense>
        {inst.test_mode !== false && <SnelLink href="/instellingen" className="rounded-full"><Badge soort="waarschuwing">Testmodus</Badge></SnelLink>}
        <SnelLink href="/leden" className="text-sm text-kop-tekst hover:text-white">
          {inClan.length} leden, {gekoppeld} op Discord
        </SnelLink>
        <LidZoekKnop />
      </PaginaKop>

      <div className="eenscherm grid gap-x-6 gap-y-8 lg:grid-cols-3 lg:gap-y-4">
        <Kaart lijst titel={nodig.length ? `Te doen (${nodig.length})` : "Te doen"} className="lg:col-span-2">
          <AandachtLijst punten={nodig} botOnline={online} />
        </Kaart>

        <Kaart lijst titel="Laatst gewijzigd" className="max-lg:order-last" actie={<KaartLink href="/logboek">Logboek</KaartLink>}>
          {wijzigingen?.length ? (
            <ul className={LIJST}>
              {wijzigingen.map((w) => (
                <li key={w.id}>
                  <SnelLink href={`/logboek?${new URLSearchParams({ wie: w.door ?? "", regel: String(w.id) })}#regel-${w.id}`} title={w.bericht} className="group block px-5 py-1">
                    <span className="block truncate text-sm font-semibold group-hover:text-merk group-hover:underline">{w.bericht}</span>
                    <span className="block text-hulp text-tekst-3">{w.door}, {geleden(w.created_at)}</span>
                  </SnelLink>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-tekst-3">{wijzigingen ? "Nog niets gewijzigd." : "Wijzigingen zijn nu niet te laden."}</p>
          )}
        </Kaart>

        <Kaart lijst titel={rankups.open.length ? `Rank-ups (${rankups.open.length})` : "Rank-ups"}
          actie={<KaartLink href="/rankups?weergave=komend">{aankomend.length} binnenkort, alles</KaartLink>}>
          <ul className={LIJST}>
            {rankups.open.slice(0, maxRankups).map((m) => (
              <li key={m.id} className={RIJ}>
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {m.member_id
                    ? <SnelLink href={`/leden?lid=${m.member_id}`} className="raak min-w-0 truncate text-sm font-semibold hover:text-merk hover:underline">{m.rsn ?? "Onbekend lid"}</SnelLink>
                    : <span className="min-w-0 truncate text-sm font-semibold">{m.rsn ?? "Onbekend lid"}</span>}
                  <span className="flex shrink-0 items-center gap-1 text-hulp">
                    <span className="sr-only">van {m.van ?? "?"} naar</span>
                    <ArrowUp aria-hidden className="size-3.5 shrink-0" />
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
            {rankups.open.length > maxRankups && (
              <li className={`${RIJ} text-sm`}>
                <SnelLink href="/rankups" className="raak text-merk hover:underline">En nog {rankups.open.length - maxRankups} af te vinken</SnelLink>
              </li>
            )}
            {netAfgevinkt && (
              <li className={RIJ}>
                <span className="min-w-0 flex-1 truncate text-sm text-tekst-3">{netAfgevinkt.rsn ?? "Onbekend lid"} net afgevinkt</span>
                <ActieFormulier actie={zetRankupTerug} stil className="shrink-0">
                  <input type="hidden" name="id" value={netAfgevinkt.id} />
                  <Knop variant="ghost" klein>Terugzetten</Knop>
                </ActieFormulier>
              </li>
            )}
          </ul>
          {aankomend.length > 0 && (
            <div className="border-t border-paneel-rand bg-paneel-hoog px-5 py-2 text-hulp text-tekst-2">
              <h3 className="font-semibold text-tekst-3">Binnenkort</h3>
              <ul>
                {aankomend.slice(0, rankups.open.length ? 2 : 3).map((a) => (
                  <li key={a.id} className="flex justify-between gap-3 max-sm:min-h-10 max-sm:items-center">
                    <SnelLink href={`/leden?lid=${a.id}`} className="raak truncate hover:text-merk hover:underline">{a.rsn ?? "Onbekend lid"} → {a.rank}</SnelLink>
                    <span className="shrink-0">{toonTijd(`${a.datum}T12:00:00Z`, "datum")}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Kaart>

        <Kaart lijst titel="Nu bezig" actie={<KaartLink href="/events">Alle events</KaartLink>}>
          <ul className={LIJST}>
            {lopend.slice(0, 5).map((l) => (
              <li key={l.sleutel}>
                <SnelLink href={l.href} className={`${RIJ} group`}>
                  <SoortIcoon soort={l.soort} klein />
                  <span className="min-w-0 flex-1" title={l.stand}>
                    <span className="block truncate text-sm font-semibold group-hover:text-merk group-hover:underline">{l.titel}</span>
                    <span className="sr-only">{soortNaam(l.soort)}. </span>
                    <span className="block truncate text-hulp text-tekst-3">{l.stand}</span>
                  </span>
                  <span className="shrink-0 text-hulp text-tekst-3">{l.tijd}</span>
                </SnelLink>
              </li>
            ))}
            {!lopend.length && <li className={`${RIJ} text-sm text-tekst-3`}>Er loopt nu niets en er is niets gepland.</li>}
          </ul>
        </Kaart>

        <Kaart lijst titel="Erbij en weg" actie={<KaartLink href="/leden">Alle leden</KaartLink>}>
          <p className="border-b border-paneel-rand bg-paneel-hoog px-5 py-1.5 text-hulp text-tekst-2">
            {mutaties30 && mutaties7
              ? <>30 dagen <b>+{mutaties30.erbij}</b> en <b>−{mutaties30.weg}</b>, deze week <b>+{mutaties7.erbij}</b> en <b>−{mutaties7.weg}</b></>
              : "Erbij en weg is nu niet te laden."}
          </p>
          {syncs && (
            <dl className="grid grid-cols-3 divide-x divide-paneel-rand border-b border-paneel-rand text-center">
              {[...maandenTerug].reverse().map((x) => (
                <div key={x.maand} className="py-1.5">
                  <dt className="text-hulp text-tekst-3">{x.maand}</dt>
                  <dd className="text-sm font-semibold"><span className="text-goed">+{x.erbij}</span> <span className="text-fout">−{x.weg}</span></dd>
                </div>
              ))}
            </dl>
          )}
          {mutaties.length > 0 ? (
            <ul aria-label="Wie erbij en wie weg" className={LIJST}>
              {mutaties.slice(0, MUTATIES_ZICHTBAAR).map((m) => <MutatieRegel key={`${m.op}-${m.soort}-${m.rsn}`} m={m} />)}
            </ul>
          ) : (
            <p className="px-5 py-3 text-sm text-tekst-3">Nog geen namen bekend. Ze verschijnen hier na de volgende sync.</p>
          )}
          {mutaties.length > MUTATIES_ZICHTBAAR && (
            <details className="border-t border-paneel-rand text-sm">
              <summary className="cursor-pointer px-5 py-2 text-merk hover:underline">Nog {mutaties.length - MUTATIES_ZICHTBAAR} tonen</summary>
              <ul className={LIJST}>
                {mutaties.slice(MUTATIES_ZICHTBAAR).map((m) => <MutatieRegel key={`${m.op}-${m.soort}-${m.rsn}`} m={m} />)}
              </ul>
            </details>
          )}
        </Kaart>
      </div>
    </>
  );
}
