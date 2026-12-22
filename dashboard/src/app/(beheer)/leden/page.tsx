import { Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LidKaart } from "@/components/LidKaart";
import { NiveauBadge } from "@/components/Niveau";
import { KoppelNurse, MainsLijst, OntkoppelNurse } from "@/components/NurseKoppeling";
import { Badge, Kaart, PaginaKop, Tabel, kiesTab, type Tab } from "@/components/ui";
import { WomVernieuwKnop } from "@/components/WomVernieuwKnop";
import { LidPaneel } from "@/components/LidPaneel";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { Zoekbalk } from "@/components/Zoekbalk";
import { bevatAlles, eenVan, getalPast, jaNee, parseZoek, zoekUitParams } from "@/lib/domein/zoek";
import { mainProbleem, mogelijkeMains, nurseRijen, type NurseRij } from "@/lib/domein/nurses";
import { teHogeRank, volgendeRankup } from "@/lib/domein/ranks";
import { leesSortering, sorteerOp, volgendeSortering } from "@/lib/domein/sorteren";
import { GRENZEN, NIVEAUS, RAIDS, kandidaten, type Kandidaat } from "@/lib/domein/teamindeling";
import { dagenTussen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Leden" };

const STATUS: Record<string, { label: string; soort: "goed" | "waarschuwing" | "neutraal" }> = {
  actief: { label: "actief", soort: "goed" },
  koppeling_nodig: { label: "geen Discord", soort: "neutraal" },
  verlaten: { label: "vertrokken", soort: "neutraal" },
};

type Zoek = {
  q?: string; status?: string; rank?: string; discord?: string; dagen?: string; vast?: string; niveau?: string; tehoog?: string;
  /** Ledenkaart open voor dit lid (`bewerk` is de oude naam). */
  lid?: string; bewerk?: string;
  tab?: string; sort?: string; aantal?: string;
};

/** Kolom → sorteersleutel. Diensttijd en join-datum zijn dezelfde volgorde, andersom. */
const SORTEER_KOLOM: Record<string, { sleutel: string; eerstAflopend?: boolean }> = {
  RSN: { sleutel: "rsn" }, Niveau: { sleutel: "niveau", eerstAflopend: true }, Rank: { sleutel: "rank", eerstAflopend: true },
  "Join-datum": { sleutel: "join" }, Dagen: { sleutel: "dagen", eerstAflopend: true }, "Volgende rank": { sleutel: "volgende" },
};
const PER_KEER = 100;
const MAX_RIJEN = 1000;

const SLEUTELS = ["rank", "status", "discord", "dagen", "vast", "niveau", "tehoog"] as const;
const TABS: Tab[] = [{ sleutel: "leden", label: "Leden" }, { sleutel: "niveaus", label: "Niveaus" }, { sleutel: "nurses", label: "Nurses" }, { sleutel: "namen", label: "Naamwijzigingen" }];
const STATUS_ALIAS: Record<string, string> = {
  koppelen: "koppeling_nodig", koppel: "koppeling_nodig", koppeling: "koppeling_nodig",
  weg: "verlaten", vertrokken: "verlaten",
};

export default async function LedenPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const gekozenId = p.lid ?? p.bewerk;
  const q = zoekUitParams(p, SLEUTELS);
  const tab = kiesTab(TABS, p.tab);
  const [leden, tiers, stats, wom, namen, kaart, mains] = await Promise.all([
    data.leden(), data.rankTiers(), data.lidStats(), data.womWaarden(["ehb", "ehp", ...RAIDS]),
    data.naamwijzigingen().catch(() => [] as data.Naamwijziging[]), // tabel bestaat pas na de migratie
    gekozenId ? data.lidKaart(gekozenId) : Promise.resolve(null),
    data.mainKoppelingen(),
  ]);
  const koppelingen = mains ?? new Map<string, string>();
  const nurses = nurseRijen(leden, koppelingen);
  const niveaus = new Map(kandidaten(stats, wom.waarden, [], true).map((k) => [k.member_id, k]));
  // Eerdere namen per lid (nieuwste eerst), voor de popup en om op een oude naam te kunnen zoeken.
  const oudeNamen = new Map<string, data.Naamwijziging[]>();
  for (const n of namen) oudeNamen.set(n.member_id, [...(oudeNamen.get(n.member_id) ?? []), n]);
  const vandaag = vandaagLokaal();
  const zoek = parseZoek(q, SLEUTELS);
  const f = zoek.filters;
  const discord = f.discord ? jaNee(f.discord[0]) : null;
  const vast = f.vast ? jaNee(f.vast[0]) : null;
  const teHoog = new Map(leden.flatMap((l) => {
    const t = teHogeRank(l, tiers, vandaag);
    return t ? [[l.id, t] as const] : [];
  }));
  const wilTeHoog = f.tehoog ? jaNee(f.tehoog[0]) : null;
  const gefilterd = leden
    .filter((l) => bevatAlles(zoek.tekst, [l.rsn, l.discord_name, ...(oudeNamen.get(l.id) ?? []).map((n) => n.oude_rsn)])
      && eenVan(f.status, l.status, STATUS_ALIAS)
      && eenVan(f.rank, l.current_rank)
      && (discord == null || Boolean(l.discord_id) === discord)
      && (vast == null || Boolean(l.manual_override) === vast)
      && (wilTeHoog == null || teHoog.has(l.id) === wilTeHoog)
      && eenVan(f.niveau, niveaus.get(l.id)?.niveau ?? "")
      && (!f.dagen || f.dagen.every((d) => getalPast(d, l.joined_clan_at ? dagenTussen(l.joined_clan_at, vandaag) : null))));
  const sortering = leesSortering(p.sort, Object.values(SORTEER_KOLOM).map((k) => k.sleutel), { sleutel: "rsn", aflopend: false });
  const rankVolgorde = new Map(tiers.map((t, i) => [t.name, i]));
  const niveauVolgorde = new Map<string, number>(NIVEAUS.map((n, i) => [n.niveau, NIVEAUS.length - i]));
  const sorteerWaarde: Record<string, (l: data.Lid) => string | number | null> = {
    rsn: (l) => l.rsn ?? null,
    niveau: (l) => niveauVolgorde.get(niveaus.get(l.id)?.niveau ?? "") ?? null,
    rank: (l) => (l.current_rank ? rankVolgorde.get(l.current_rank) ?? null : null),
    join: (l) => l.joined_clan_at,
    dagen: (l) => (l.joined_clan_at ? dagenTussen(l.joined_clan_at, vandaag) : null),
    volgende: (l) => volgendeRankup(l, tiers)?.datum ?? null,
  };
  const toon = Math.min(MAX_RIJEN, Math.max(PER_KEER, Math.trunc(Number(p.aantal) || PER_KEER)));
  const gesorteerd = sorteerOp(gefilterd, sorteerWaarde[sortering.sleutel], sortering.aflopend);
  const filterParams = Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== "bewerk" && k !== "lid" && k !== "tab" && v)) as Record<string, string>;
  // Filteren of sorteren begint weer bovenaan; een ledenkaart openen houdt de lengte van de lijst.
  const zonderAantal = Object.fromEntries(Object.entries(filterParams).filter(([k]) => k !== "aantal"));
  const tabParams: Record<string, string> = tab === "leden" ? {} : { tab };
  const kaartHref = (id: string) => `/leden?${new URLSearchParams({ ...tabParams, ...filterParams, lid: id })}`;
  const sluitHref = `/leden${Object.keys({ ...tabParams, ...filterParams }).length ? `?${new URLSearchParams({ ...tabParams, ...filterParams })}` : ""}`;
  const kolomSortering = Object.fromEntries(Object.entries(SORTEER_KOLOM).map(([kop, k]) => [kop, {
    href: `/leden?${new URLSearchParams({ ...zonderAantal, sort: volgendeSortering(sortering, k.sleutel, k.eerstAflopend) })}`,
    actief: sortering.sleutel === k.sleutel ? (sortering.aflopend ? "aflopend" : "oplopend") : null,
  } as const]));

  // De snelkeuzes boven de lijst: een filter op de lijst, of een ander overzicht van dezelfde leden.
  const status = tab === "leden" ? p.status : null;
  const zonderMain = mains ? nurses.filter((r) => !r.main).length : 0;
  const chips = [
    { label: `Iedereen ${leden.length}`, href: "/leden", actief: tab === "leden" && !status },
    { label: "Zonder Discord", href: "/leden?status=koppeling_nodig", actief: status === "koppeling_nodig" },
    { label: zonderMain ? `Nurses (${zonderMain} zonder main)` : "Nurses", href: "/leden?tab=nurses", actief: tab === "nurses" },
    { label: "Niveaus", href: "/leden?tab=niveaus", actief: tab === "niveaus" },
    { label: "Oude namen", href: "/leden?tab=namen", actief: tab === "namen" },
    { label: "Vertrokken", href: "/leden?status=verlaten", actief: status === "verlaten" },
  ];
  // Met een open kaart is er minder ruimte: dan alleen de kolommen om iemand te herkennen.
  const smal = !!kaart;

  return (
    <>
      <PaginaKop titel="Leden" uitleg="Zoek leden, zie hun rank en diensttijd, en pas join-datum of rank aan. &quot;Geen Discord&quot; is gewoon prima: het lid krijgt rank-ups, alleen zonder tag of rol. Zit iemand wel in de Discord, dan koppelt het lid zich met /koppel, of staff met /koppellid. Klik op een naam voor de ledenkaart." />

      <nav aria-label="Welke leden" className="mb-6 flex flex-wrap gap-2">
        {chips.map((c) => (
          <Link key={c.href} href={c.href} aria-current={c.actief ? "true" : undefined}
            className={`flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold shadow-vlak ${
              c.actief ? "bg-tekst text-white" : "bg-paneel text-tekst hover:text-merk"}`}>{c.label}</Link>
        ))}
      </nav>

      {(tab === "nurses" || kaart) && <MainsLijst namen={mogelijkeMains(leden, koppelingen).map((l) => l.rsn!)} />}

      <div className={kaart ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_26rem]" : undefined}>
      <div className="min-w-0">
      {tab === "niveaus" && <Niveaus lijst={[...niveaus.values()]} leden={leden} kaartHref={kaartHref} />}
      {tab === "nurses" && <Nurses rijen={nurses} klaar={!!mains} kaartHref={kaartHref} />}
      {tab === "namen" && <Namen namen={namen} leden={leden} kaartHref={kaartHref} />}
      {tab === "leden" && (<>

      <Zoekbalk placeholder="Zoek op RSN (ook oude namen) of Discord-naam" waarden={zonderAantal} aantal={gefilterd.length}
        totaal={leden.length} eenheid="leden" filters={[
          { naam: "status", label: "Status", opties: Object.entries(STATUS).map(([k, v]) => ({ waarde: k, label: v.label })) },
          { naam: "rank", label: "Rank", opties: tiers.map((t) => ({ waarde: t.name, label: t.name })) },
          { naam: "dagen", label: "Diensttijd", opties: [
            { waarde: "<30", label: "Korter dan 30 dagen" }, { waarde: "30-90", label: "30 tot 90 dagen" },
            { waarde: "91-365", label: "3 maanden tot 1 jaar" }, { waarde: ">365", label: "Langer dan 1 jaar" }] },
          { naam: "discord", label: "Discord", opties: [{ waarde: "ja", label: "Gekoppeld" }, { waarde: "nee", label: "Niet gekoppeld" }] },
          { naam: "vast", label: "Rank vast", opties: [{ waarde: "ja", label: "Vastgezet" }, { waarde: "nee", label: "Automatisch" }] },
          { naam: "tehoog", label: "Rank te hoog", opties: [{ waarde: "ja", label: "Te hoog voor de dagen" }] },
          { naam: "niveau", label: "Niveau", opties: NIVEAUS.map((n) => ({ waarde: n.niveau, label: n.label })) },
        ]} />

      <Kaart>
        <Tabel compact koppen={smal ? ["RSN", "Niveau", "Rank", "Dagen"] : ["RSN", "Niveau", "Rank", "Join-datum", "Dagen", "Volgende rank", "Discord", "Status"]} leeg={!gesorteerd.length}
          leegTekst="Geen leden gevonden. Pas je zoekopdracht of filters aan." sorteer={kolomSortering}>
          {gesorteerd.slice(0, toon).map((l) => {
            const volgende = volgendeRankup(l, tiers);
            return (
              <tr key={l.id} className={l.id === gekozenId ? "bg-goud-zacht" : undefined}>
                <td>
                  <Link href={kaartHref(l.id)} scroll={false} className="font-medium text-merk hover:underline">{l.rsn ?? "?"}</Link>
                  {oudeNamen.get(l.id)?.length ? (
                    <div className="text-hulp text-tekst-3">was {oudeNamen.get(l.id)![0].oude_rsn}</div>
                  ) : null}
                </td>
                <td>{niveaus.get(l.id) ? <NiveauBadge niveau={niveaus.get(l.id)!.niveau} eigen={!!niveaus.get(l.id)!.eigen} /> : "—"}</td>
                <td>{l.current_rank ?? "—"}{l.manual_override && <Lock role="img" aria-label="vastgezet" className="ml-1.5 inline size-3.5 text-tekst-3" />}
                  {teHoog.has(l.id) && <span className="ml-2"><Badge soort="waarschuwing">te hoog</Badge></span>}</td>
                {!smal && <td className="whitespace-nowrap">{l.joined_clan_at ? toonTijd(`${l.joined_clan_at}T12:00:00Z`, "datum") : "onbekend"}</td>}
                <td>{l.joined_clan_at ? dagenTussen(l.joined_clan_at, vandaag) : "—"}</td>
                {!smal && (<>
                <td className="whitespace-nowrap text-tekst-2">
                  {volgende ? `${volgende.rank} op ${toonTijd(`${volgende.datum}T12:00:00Z`, "datum")}` : "—"}
                </td>
                <td className="text-tekst-2">{l.discord_name ?? (l.discord_id ? "gekoppeld" : "—")}</td>
                <td><Badge soort={STATUS[l.status]?.soort}>{STATUS[l.status]?.label ?? l.status}</Badge></td>
                </>)}
              </tr>
            );
          })}
        </Tabel>
        {gesorteerd.length > toon && (
          <p className="mt-3 text-center text-sm">
            <Link href={`/leden?${new URLSearchParams({ ...filterParams, aantal: String(toon + PER_KEER) })}`} scroll={false}
              className="knop-secundair">Meer tonen ({toon} van {gesorteerd.length})</Link>
          </p>
        )}
      </Kaart>
      </>)}
      </div>
      {kaart && (
        <LidPaneel key={kaart.lid.id} titel={kaart.lid.rsn ?? "Lid"} sluitHref={sluitHref}>
          <LidKaart key={kaart.lid.id} kaart={kaart} tiers={tiers} niveau={niveaus.get(kaart.lid.id) ?? null}
            leden={leden} koppelingen={mains} kaartHref={kaartHref} />
        </LidPaneel>
      )}
      </div>
    </>
  );
}

/** Tabblad Niveaus: waarop het niveau is gebaseerd, en per lid de cijfers. Klik op een naam voor de popup. */
function Niveaus({ lijst, leden, kaartHref }: {
  lijst: Kandidaat[]; leden: { id: string; rsn: string | null; current_rank: string | null }[]; kaartHref: (id: string) => string;
}) {
  const g = GRENZEN;
  const perLid = new Map(leden.map((l) => [l.id, l]));
  const geordend = [...lijst].sort((a, b) => NIVEAUS.findIndex((n) => n.niveau === a.niveau) - NIVEAUS.findIndex((n) => n.niveau === b.niveau)
    || b.score - a.score);
  const telling = NIVEAUS.map((n) => ({ ...n, aantal: lijst.filter((k) => k.niveau === n.niveau).length }));
  const zonderWom = !lijst.some((k) => k.raids !== null);
  return (
    <div className="flex flex-col gap-6">
      <Kaart titel="Waarop is het niveau gebaseerd?" uitleg="Vaste grenzen, zoals de OSRS-community early, mid en endgame indeelt. Het percentage per niveau maakt niet uit.">
        <ul className="grid gap-3 text-sm sm:grid-cols-3">
          <li className="rounded-lg border border-merk/40 bg-goud-zacht p-3">
            <NiveauBadge niveau="endgame" />
            <p className="mt-2 text-tekst-2">Combat {g.endgame.combat}+ (base 90+) én {g.endgame.raids}+ raids (CoX, ToB, ToA samen) of {g.endgame.ehb}+ EHB. Of {g.endgame.ehbAltijd}+ EHB, wat het combat level ook is.</p>
          </li>
          <li className="rounded-lg border border-info/30 bg-info/5 p-3">
            <NiveauBadge niveau="midgame" />
            <p className="mt-2 text-tekst-2">Combat {g.midgame.combat}+ (base 70 tot 90), of combat {g.midgame.combatMetBossen}+ met {g.midgame.ehb}+ EHB. Doet GWD, Zulrah, Vorkath, Barrows en slayerbosses.</p>
          </li>
          <li className="rounded-lg border border-paneel-rand p-3">
            <NiveauBadge niveau="beginner" />
            <p className="mt-2 text-tekst-2">Alles daaronder: nog aan het opbouwen, met quests, basis-combat en de eerste bosses.</p>
          </li>
        </ul>
        <p className="mt-3 text-hulp text-tekst-3">
          Weet je het beter? Klik op een naam en kies op de ledenkaart een eigen niveau; dat wint altijd. Binnen een niveau verdeelt de bingo
          op speelsterkte (combat, totaal level, EHP, EHB en de KC op de bosses van de kaart).
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <WomVernieuwKnop />
          {zonderWom && <span className="text-hulp text-let-op">Raids-KC is nog niet opgehaald; tot dan telt alleen combat en EHB.</span>}
        </div>
      </Kaart>

      <Kaart titel={`Actieve leden (${lijst.length})`} uitleg={telling.map((t) => `${t.aantal} ${t.label.toLowerCase()}`).join(" · ")}>
        <Tabel koppen={["RSN", "Niveau", "Waarom", "Combat", "Totaal", "EHB", "EHP", "Raids"]} leeg={!lijst.length}
          leegTekst="Nog geen stats. Na de eerste WOM-sync verschijnen de leden hier.">
          {geordend.map((k) => {
            const l = perLid.get(k.member_id);
            return (
              <tr key={k.member_id}>
                <td><Link href={kaartHref(k.member_id)} scroll={false} className="font-medium text-merk hover:underline">{l?.rsn ?? k.naam}</Link></td>
                <td><NiveauBadge niveau={k.niveau} eigen={!!k.eigen} /></td>
                <td className="max-w-xs text-hulp text-tekst-3">{k.eigen ? `eigen keuze (berekend: ${k.berekend})` : k.reden}</td>
                <td className="tabular-nums">{k.combat}</td>
                <td className="tabular-nums">{k.totaal}</td>
                <td className="tabular-nums">{k.ehb}</td>
                <td className="tabular-nums">{k.ehp ?? "—"}</td>
                <td className="tabular-nums">{k.raids ?? "—"}</td>
              </tr>
            );
          })}
        </Tabel>
      </Kaart>
    </div>
  );
}

/** Tabblad Nurses: elke nurse is een alt; hier hang je hem aan het main-account. */
function Nurses({ rijen, klaar, kaartHref }: { rijen: NurseRij<data.Lid>[]; klaar: boolean; kaartHref: (id: string) => string }) {
  const zonder = rijen.filter((r) => !r.main).length;
  return (
    <Kaart titel={`Nurses (${rijen.length})`}
      uitleg={`Nurses zijn alts. Koppel ze aan de main van dezelfde speler, dan zie je op beide ledenkaarten bij wie ze horen. ${
        zonder ? `Nog ${zonder} zonder main.` : "Ze hebben allemaal een main."}`}>
      {!klaar && <p className="mb-3 text-sm text-let-op">Koppelen kan zodra de database is bijgewerkt.</p>}
      <Tabel koppen={["Nurse", "Main", "Rank van de main", "Koppelen", ""]} leeg={!rijen.length} leegTekst="Er zijn geen leden met de rank Nurse.">
        {rijen.map(({ nurse, main }) => {
          const n = { id: nurse.id, rsn: nurse.rsn ?? "Onbekend" };
          return (
            <tr key={nurse.id}>
              <td><Link href={kaartHref(nurse.id)} scroll={false} className="font-medium text-merk hover:underline">{n.rsn}</Link></td>
              <td>{main
                ? <Link href={kaartHref(main.id)} scroll={false} className="text-merk hover:underline">{main.rsn ?? "?"}</Link>
                : <span className="text-tekst-3">nog geen main</span>}</td>
              <td>{main ? (mainProbleem(main) ? <Badge soort="waarschuwing">{mainProbleem(main)}</Badge> : main.current_rank ?? "—") : "—"}</td>
              <td>{klaar ? <KoppelNurse nurse={n} main={main?.rsn} /> : "—"}</td>
              <td>{main && <OntkoppelNurse nurse={n} main={main.rsn ?? ""} />}</td>
            </tr>
          );
        })}
      </Tabel>
    </Kaart>
  );
}

const NAAM_BRON: Record<string, string> = { sync: "gezien bij WOM-sync", wom: "Wise Old Man", staff: "staff" };

/** Tabblad Naamwijzigingen: alle bekende RSN-wijzigingen, nieuwste eerst. */
function Namen({ namen, leden, kaartHref }: {
  namen: data.Naamwijziging[]; leden: { id: string; rsn: string | null }[]; kaartHref: (id: string) => string;
}) {
  const huidig = new Map(leden.map((l) => [l.id, l.rsn]));
  return (
    <Kaart titel={`Naamwijzigingen (${namen.length})`}
      uitleg="De bot ziet een nieuwe naam bij de WOM-sync (Wise Old Man volgt de speler, niet de naam) en haalt ook de eerdere naamwijzigingen van de groep op. Zoeken op een oude naam kan gewoon bij Leden.">
      <Tabel koppen={["Wanneer", "Oude naam", "Nieuwe naam", "Nu", "Bron"]} leeg={!namen.length}
        leegTekst="Nog geen naamwijzigingen bekend. Ze verschijnen na de volgende WOM-sync.">
        {namen.map((n) => (
          <tr key={n.id}>
            <td className="whitespace-nowrap text-tekst-2">{toonTijd(n.gewijzigd_op, "kort")}</td>
            <td className="text-tekst-2">{n.oude_rsn}</td>
            <td className="font-medium text-tekst">{n.nieuwe_rsn}</td>
            <td>{huidig.get(n.member_id)
              ? <Link href={kaartHref(n.member_id)} scroll={false} className="text-merk hover:underline">{huidig.get(n.member_id)}</Link>
              : "—"}</td>
            <td className="text-hulp text-tekst-3">{NAAM_BRON[n.bron] ?? n.bron}</td>
          </tr>
        ))}
      </Tabel>
    </Kaart>
  );
}
