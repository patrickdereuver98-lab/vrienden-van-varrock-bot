import type { Metadata } from "next";

import { DiscordLijst, Koppelen } from "@/components/Koppelen";
import { LedenTabel } from "@/components/LedenTabel";
import { LidKaart } from "@/components/LidKaart";
import { NiveauBadge } from "@/components/Niveau";
import { SchuifRij } from "@/components/SchuifRij";
import { KoppelNurse, MainsLijst, OntkoppelNurse } from "@/components/NurseKoppeling";
import { Badge, Kaart, PaginaKop, Tabel, kiesTab, type Tab } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import { WomVernieuwKnop } from "@/components/WomVernieuwKnop";
import { LidPaneel } from "@/components/LidPaneel";
import { NieuweLeden } from "@/components/NieuweLeden";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { filterUitParams, type LidRij } from "@/lib/domein/ledenfilter";
import { koppelRijen, vrijeDiscord, zoektKoppeling } from "@/lib/domein/koppelen";
import { mogelijkeMaatjes, nieuweLeden } from "@/lib/domein/nieuw";
import { mainProbleem, mogelijkeMains, nurseRijen, type NurseRij } from "@/lib/domein/nurses";
import { teHogeRank, volgendeRankup } from "@/lib/domein/ranks";
import { GRENZEN, NIVEAUS, RAIDS, kandidaten, type Kandidaat } from "@/lib/domein/teamindeling";
import { dagenTussen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Leden" };

type Zoek = {
  q?: string; status?: string; rank?: string; discord?: string; aandacht?: string; tehoog?: string; sort?: string; tab?: string;
  /** Ledenkaart open voor dit lid (`bewerk` is de oude naam). */
  lid?: string; bewerk?: string;
  /** Niveaus: hoeveel leden er in beeld staan. */
  aantal?: string;
};

const PER_KEER = 25;

const TABS: Tab[] = [{ sleutel: "leden", label: "Leden" }, { sleutel: "nieuw", label: "Nieuw" }, { sleutel: "koppelen", label: "Koppelen" }, { sleutel: "niveaus", label: "Niveaus" }, { sleutel: "nurses", label: "Nurses" }, { sleutel: "namen", label: "Naamwijzigingen" }];
export default async function LedenPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const gekozenId = p.lid ?? p.bewerk;
  const tab = kiesTab(TABS, p.tab);
  const cijfersNodig = tab === "leden" || tab === "niveaus" || !!gekozenId;
  const [leden, tiers, stats, wom, namen, kaart, mains, discord, voorstellen, vooraf, maatjes, deelname] = await Promise.all([
    data.leden(), data.rankTiers(),
    // Stats en WOM-cijfers zijn het zwaarst; Nurses en Naamwijzigingen tonen ze niet (een ledenkaart wel).
    cijfersNodig ? data.lidStats() : Promise.resolve([]),
    data.womWaarden(cijfersNodig ? ["ehb", "ehp", ...RAIDS, "xp_30d"] : []),
    data.naamwijzigingen().catch(() => [] as data.Naamwijziging[]), // tabel bestaat pas na de migratie
    gekozenId ? data.lidKaart(gekozenId) : Promise.resolve(null),
    data.mainKoppelingen(),
    // De ledenkaart heeft de lijst nodig om zelf iemand te kunnen kiezen.
    tab === "koppelen" || gekozenId ? data.discordLeden() : Promise.resolve(null),
    data.koppelVoorstellen(),
    tab === "koppelen" ? data.koppelVooraf() : Promise.resolve([]),
    data.maatjes(),
    tab === "nieuw" ? data.deelname() : Promise.resolve(new Map()),
  ]);
  const vrij = vrijeDiscord(discord ?? [], leden);
  const koppelingen = mains ?? new Map<string, string>();
  const nurses = nurseRijen(leden, koppelingen);
  const niveaus = new Map(kandidaten(stats, wom.waarden, [], true).map((k) => [k.member_id, k]));
  // Eerdere namen per lid (nieuwste eerst), voor de popup en om op een oude naam te kunnen zoeken.
  const oudeNamen = new Map<string, data.Naamwijziging[]>();
  for (const n of namen) oudeNamen.set(n.member_id, [...(oudeNamen.get(n.member_id) ?? []), n]);
  const vandaag = vandaagLokaal();
  const nieuw = nieuweLeden(leden, deelname, maatjes, vandaag);
  const xp = wom.waarden.xp_30d;
  const teHoog = new Set(leden.filter((l) => teHogeRank(l, tiers, vandaag)).map((l) => l.id));
  const rankVolgorde = new Map(tiers.map((t, i) => [t.name, i]));
  const niveauVolgorde = new Map<string, number>(NIVEAUS.map((n, i) => [n.niveau, NIVEAUS.length - i]));
  const rijen: LidRij[] = leden.map((l) => {
    const volgende = volgendeRankup(l, tiers);
    const niveau = niveaus.get(l.id);
    return {
      id: l.id, rsn: l.rsn, oudeNamen: (oudeNamen.get(l.id) ?? []).map((n) => n.oude_rsn),
      discord: l.discord_name ?? (l.discord_id ? "gekoppeld" : null), gekoppeld: !!l.discord_id, status: l.status,
      rank: l.current_rank, rankVolgorde: l.current_rank ? rankVolgorde.get(l.current_rank) ?? null : null,
      vast: !!l.manual_override, teHoog: teHoog.has(l.id),
      niveau: niveau?.niveau ?? null, niveauEigen: !!niveau?.eigen, niveauVolgorde: niveauVolgorde.get(niveau?.niveau ?? "") ?? null,
      join: l.joined_clan_at, dagen: l.joined_clan_at ? dagenTussen(l.joined_clan_at, vandaag) : null,
      volgendeRank: volgende?.rank ?? null, volgendeDatum: volgende?.datum ?? null,
      xp30: xp?.[String(l.womId)] ?? null,
    };
  });
  const filterParams = Object.fromEntries(Object.entries(p).filter(([k, v]) => !["bewerk", "lid", "tab"].includes(k) && v)) as Record<string, string>;
  const tabParams: Record<string, string> = tab === "leden" ? {} : { tab };
  const kaartHref = (id: string) => `/leden?${new URLSearchParams({ ...tabParams, ...filterParams, lid: id })}`;
  const sluitHref = `/leden${Object.keys({ ...tabParams, ...filterParams }).length ? `?${new URLSearchParams({ ...tabParams, ...filterParams })}` : ""}`;

  const zonderMain = mains ? nurses.filter((r) => !r.main).length : 0;
  const zoekend = new Set(leden.filter(zoektKoppeling).map((l) => l.id));
  const metSuggestie = new Set(voorstellen.map((v) => v.member_id).filter((id) => zoekend.has(id))).size;
  // Andere weergaven van dezelfde leden; filteren doe je in de lijst zelf.
  const chips = [
    { label: "Leden", href: "/leden", actief: tab === "leden" },
    { label: nieuw.length ? `Nieuw (${nieuw.length})` : "Nieuw", href: "/leden?tab=nieuw", actief: tab === "nieuw" },
    { label: metSuggestie ? `Koppelen (${metSuggestie})` : "Koppelen", href: "/leden?tab=koppelen", actief: tab === "koppelen" },
    { label: zonderMain ? `Nurses (${zonderMain})` : "Nurses", href: "/leden?tab=nurses", actief: tab === "nurses" },
  ];
  // Die je zelden nodig hebt staan er klein naast.
  const extra = [
    { label: "Niveaus", href: "/leden?tab=niveaus", actief: tab === "niveaus" },
    { label: "Oude namen", href: "/leden?tab=namen", actief: tab === "namen" },
  ];
  return (
    <>
      <PaginaKop titel="Leden" uitleg="Zoek leden, zie hun rank en diensttijd, en pas join-datum of rank aan. &quot;Geen Discord&quot; is gewoon prima: het lid krijgt rank-ups, alleen zonder tag of rol. Zit iemand wel in de Discord, koppel dan bij Koppelen, of met /koppellid in Discord. Klik op een naam voor de ledenkaart." />

      <nav aria-label="Welke leden" className="mb-4 sm:mb-6">
        <SchuifRij className="flex gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible">
        {chips.map((c) => (
          <SnelLink key={c.href} href={c.href} aria-current={c.actief ? "true" : undefined}
            className={`flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold shadow-vlak ${
              c.actief ? "bg-tekst text-white" : "bg-paneel text-tekst hover:text-merk"}`}>{c.label}</SnelLink>
        ))}
        <div className="flex shrink-0 items-center gap-1 sm:ml-auto">
          {extra.map((c) => (
            <SnelLink key={c.href} href={c.href} aria-current={c.actief ? "true" : undefined}
              className={`flex min-h-10 items-center whitespace-nowrap px-2 text-sm underline-offset-4 hover:text-merk hover:underline ${
                c.actief ? "font-semibold text-merk underline" : "text-tekst-2"}`}>{c.label}</SnelLink>
          ))}
        </div>
        </SchuifRij>
      </nav>

      {(tab === "nurses" || kaart) && <MainsLijst namen={mogelijkeMains(leden, koppelingen).map((l) => l.rsn!)} />}

      {/* Op het tabblad Koppelen staat deze lijst er al. */}
      {kaart && tab !== "koppelen" && <DiscordLijst vrij={vrij} />}

      <div className={kaart ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_26rem]" : undefined}>
      <div className="min-w-0">
      {tab === "niveaus" && <Niveaus lijst={[...niveaus.values()]} leden={leden} kaartHref={kaartHref}
        toon={Math.ceil(Math.max(1, Number(p.aantal) || PER_KEER) / PER_KEER) * PER_KEER} />}
      {tab === "koppelen" && <Koppelen rijen={koppelRijen(leden, voorstellen, vrij)} vrij={vrij} vooraf={vooraf} discord={discord} kaartHref={kaartHref} />}
      {tab === "nieuw" && <NieuweLeden rijen={nieuw} maatjes={mogelijkeMaatjes(leden, vandaag).map((l) => l.rsn!)} kaartHref={kaartHref} />}
      {tab === "nurses" && <Nurses rijen={nurses} klaar={!!mains} kaartHref={kaartHref} />}
      {tab === "namen" && <Namen namen={namen} leden={leden} kaartHref={kaartHref} />}
      {tab === "leden" && (
        <LedenTabel rijen={rijen} ranks={tiers.map((t) => t.name)} begin={filterUitParams(p)}
          sortBegin={p.sort} gekozenId={kaart?.lid.id} vandaag={vandaag} xpBekend={!!xp} xpVers={wom.vers.has("xp_30d")} />
      )}
      </div>
      {kaart && (
        <LidPaneel key={kaart.lid.id} titel={kaart.lid.rsn ?? "Lid"} sluitHref={sluitHref}>
          <LidKaart key={kaart.lid.id} kaart={kaart} tiers={tiers} niveau={niveaus.get(kaart.lid.id) ?? null} xp30={xp?.[String(kaart.lid.womId)] ?? null}
            leden={leden} koppelingen={mains} maatje={leden.find((l) => l.id === maatjes.get(kaart.lid.id))?.rsn ?? null} kaartHref={kaartHref} kanKoppelen={vrij.length > 0} />
        </LidPaneel>
      )}
      </div>
    </>
  );
}

/** Tabblad Niveaus: waarop het niveau is gebaseerd, en per lid de cijfers. Klik op een naam voor de popup. */
function Niveaus({ lijst, leden, kaartHref, toon }: {
  lijst: Kandidaat[]; leden: { id: string; rsn: string | null; current_rank: string | null }[]; kaartHref: (id: string) => string; toon: number;
}) {
  const g = GRENZEN;
  const perLid = new Map(leden.map((l) => [l.id, l]));
  const geordend = [...lijst].sort((a, b) => NIVEAUS.findIndex((n) => n.niveau === a.niveau) - NIVEAUS.findIndex((n) => n.niveau === b.niveau)
    || b.score - a.score);
  const telling = NIVEAUS.map((n) => ({ ...n, aantal: lijst.filter((k) => k.niveau === n.niveau).length }));
  const zonderWom = !lijst.some((k) => k.raids !== null);
  return (
    <div className="flex flex-col gap-6">
      <Kaart>
        <details>
        <summary className="cursor-pointer text-sm font-semibold">Waarop is het niveau gebaseerd?</summary>
        <p className="mb-3 mt-2 text-hulp text-tekst-3">Vaste grenzen, zoals de OSRS-community early, mid en endgame indeelt. Het percentage per niveau maakt niet uit.</p>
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
        </details>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <WomVernieuwKnop />
          {zonderWom && <span className="text-hulp text-let-op">Raids-KC is nog niet opgehaald; tot dan telt alleen combat en EHB.</span>}
        </div>
      </Kaart>

      <Kaart titel={`Actieve leden (${lijst.length})`} uitleg={telling.map((t) => `${t.aantal} ${t.label.toLowerCase()}`).join(" · ")}>
        <Tabel koppen={["RSN", "Niveau", "Waarom", "Combat", "Totaal", "EHB", "EHP", "Raids"]} leeg={!lijst.length}
          leegTekst="Nog geen stats. Na de eerste WOM-sync verschijnen de leden hier.">
          {geordend.slice(0, toon).map((k) => {
            const l = perLid.get(k.member_id);
            return (
              <tr key={k.member_id}>
                <td><SnelLink href={kaartHref(k.member_id)} scroll={false} className="font-medium text-merk hover:underline">{l?.rsn ?? k.naam}</SnelLink></td>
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
        {geordend.length > toon && (
          <p className="mt-3 text-center">
            <SnelLink href={`/leden?tab=niveaus&aantal=${toon + PER_KEER}`} scroll={false} className="knop-secundair">Toon meer ({toon} van {geordend.length})</SnelLink>
          </p>
        )}
      </Kaart>
    </div>
  );
}

/** Tabblad Nurses: elke nurse is een alt; hier hang je hem aan het main-account. */
function Nurses({ rijen, klaar, kaartHref }: { rijen: NurseRij<data.Lid>[]; klaar: boolean; kaartHref: (id: string) => string }) {
  const zonder = rijen.filter((r) => !r.main).length;
  return (
    <Kaart titel={`Nurses (${rijen.length})`}
      uitleg={`Nurses zijn alts. Koppel ze aan de main van dezelfde speler, dan zie je op beide ledenkaarten bij wie ze horen.${
        !rijen.length ? "" : zonder ? ` Nog ${zonder} zonder main.` : " Ze hebben allemaal een main."}`}>
      {!klaar && <p className="mb-3 text-sm text-let-op">Koppelen kan zodra de database is bijgewerkt.</p>}
      <Tabel koppen={["Nurse", "Main", "Rank van de main", "Koppelen", ""]} leeg={!rijen.length} leegTekst="Er zijn geen leden met de rank Nurse.">
        {rijen.map(({ nurse, main }) => {
          const n = { id: nurse.id, rsn: nurse.rsn ?? "Onbekend" };
          return (
            <tr key={nurse.id}>
              <td><SnelLink href={kaartHref(nurse.id)} scroll={false} className="font-medium text-merk hover:underline">{n.rsn}</SnelLink></td>
              <td>{main
                ? <SnelLink href={kaartHref(main.id)} scroll={false} className="text-merk hover:underline">{main.rsn ?? "?"}</SnelLink>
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
              ? <SnelLink href={kaartHref(n.member_id)} scroll={false} className="text-merk hover:underline">{huidig.get(n.member_id)}</SnelLink>
              : "—"}</td>
            <td className="text-hulp text-tekst-3">{NAAM_BRON[n.bron] ?? n.bron}</td>
          </tr>
        ))}
      </Tabel>
    </Kaart>
  );
}
