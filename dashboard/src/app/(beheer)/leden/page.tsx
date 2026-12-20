import { Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { LidPopup, type PopupLid } from "@/components/LidPopup";
import { NiveauBadge } from "@/components/Niveau";
import { Badge, Kaart, PaginaKop, Tabbladen, Tabel, kiesTab, type Tab } from "@/components/ui";
import { WomVernieuwKnop } from "@/components/WomVernieuwKnop";
import { werkLidBij } from "@/lib/acties";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { Zoekbalk } from "@/components/Zoekbalk";
import { bevatAlles, eenVan, getalPast, jaNee, parseZoek, zoekUitParams } from "@/lib/domein/zoek";
import { volgendeRankup } from "@/lib/domein/ranks";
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
  q?: string; status?: string; rank?: string; discord?: string; dagen?: string; vast?: string; niveau?: string; bewerk?: string;
  tab?: string; sort?: string;
};

/** Kolom → sorteersleutel. Diensttijd en join-datum zijn dezelfde volgorde, andersom. */
const SORTEER_KOLOM: Record<string, { sleutel: string; eerstAflopend?: boolean }> = {
  RSN: { sleutel: "rsn" }, Niveau: { sleutel: "niveau", eerstAflopend: true }, Rank: { sleutel: "rank", eerstAflopend: true },
  "Join-datum": { sleutel: "join" }, Dagen: { sleutel: "dagen", eerstAflopend: true }, "Volgende rank": { sleutel: "volgende" },
};
const MAX_RIJEN = 500;

const SLEUTELS = ["rank", "status", "discord", "dagen", "vast", "niveau"] as const;
const TABS: Tab[] = [{ sleutel: "leden", label: "Leden" }, { sleutel: "niveaus", label: "Niveaus" }, { sleutel: "namen", label: "Naamwijzigingen" }];
const STATUS_ALIAS: Record<string, string> = {
  koppelen: "koppeling_nodig", koppel: "koppeling_nodig", koppeling: "koppeling_nodig",
  weg: "verlaten", vertrokken: "verlaten",
};

export default async function LedenPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const { bewerk } = p;
  const q = zoekUitParams(p, SLEUTELS);
  const tab = kiesTab(TABS, p.tab);
  const [leden, tiers, stats, wom, namen] = await Promise.all([
    data.leden(), data.rankTiers(), data.lidStats(), data.womWaarden(["ehb", "ehp", ...RAIDS]),
    data.naamwijzigingen().catch(() => [] as data.Naamwijziging[]), // tabel bestaat pas na de migratie
  ]);
  const niveaus = new Map(kandidaten(stats, wom.waarden, [], true).map((k) => [k.member_id, k]));
  // Eerdere namen per lid (nieuwste eerst), voor de popup en om op een oude naam te kunnen zoeken.
  const oudeNamen = new Map<string, data.Naamwijziging[]>();
  for (const n of namen) oudeNamen.set(n.member_id, [...(oudeNamen.get(n.member_id) ?? []), n]);
  const popup = (id: string, rsn: string | null, rank: string | null): PopupLid | null => {
    const k = niveaus.get(id);
    return k ? { ...k, rsn: rsn ?? k.naam, rank, eerdereNamen: (oudeNamen.get(id) ?? []).map((n) => ({ naam: n.oude_rsn, tot: n.gewijzigd_op })) } : null;
  };
  const vandaag = vandaagLokaal();
  const zoek = parseZoek(q, SLEUTELS);
  const f = zoek.filters;
  const discord = f.discord ? jaNee(f.discord[0]) : null;
  const vast = f.vast ? jaNee(f.vast[0]) : null;
  const gefilterd = leden
    .filter((l) => bevatAlles(zoek.tekst, [l.rsn, l.discord_name, ...(oudeNamen.get(l.id) ?? []).map((n) => n.oude_rsn)])
      && eenVan(f.status, l.status, STATUS_ALIAS)
      && eenVan(f.rank, l.current_rank)
      && (discord == null || Boolean(l.discord_id) === discord)
      && (vast == null || Boolean(l.manual_override) === vast)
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
  const gesorteerd = sorteerOp(gefilterd, sorteerWaarde[sortering.sleutel], sortering.aflopend);
  const geselecteerd = leden.find((l) => l.id === bewerk);
  const filterParams = Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== "bewerk" && k !== "tab" && v)) as Record<string, string>;
  const kolomSortering = Object.fromEntries(Object.entries(SORTEER_KOLOM).map(([kop, k]) => [kop, {
    href: `/leden?${new URLSearchParams({ ...filterParams, sort: volgendeSortering(sortering, k.sleutel, k.eerstAflopend) })}`,
    actief: sortering.sleutel === k.sleutel ? (sortering.aflopend ? "aflopend" : "oplopend") : null,
  } as const]));
  const terug = `/leden?${new URLSearchParams(filterParams)}`;

  return (
    <>
      <PaginaKop titel="Leden" uitleg="Zoek leden, zie hun rank en diensttijd, en pas join-datum of rank aan. &quot;Geen Discord&quot; is gewoon prima: het lid krijgt rank-ups, alleen zonder tag of rol. Zit iemand wel in de Discord, dan koppelt het lid zich met /koppel, of staff met /koppellid. Klik op een naam voor de stats." />

      <Tabbladen tabs={TABS} actief={tab} basis="/leden" label="Leden en niveaus" />

      {tab === "niveaus" && <Niveaus lijst={[...niveaus.values()]} leden={leden} />}
      {tab === "namen" && <Namen namen={namen} leden={leden} />}
      {tab === "leden" && (<>

      {geselecteerd && (
        <Kaart titel={`Bewerk ${geselecteerd.rsn ?? "lid"}`} className="mb-6"
          actie={<Link href={terug} className="text-sm text-tekst-2 hover:text-white">Sluiten</Link>}>
          <ActieFormulier actie={werkLidBij} className="grid gap-4 sm:grid-cols-4 sm:items-end">
            <input type="hidden" name="id" value={geselecteerd.id} />
            <input type="hidden" name="rsn" value={geselecteerd.rsn ?? ""} />
            <div>
              <label className="label" htmlFor="joined">Join-datum</label>
              <input id="joined" name="joined_clan_at" type="date" defaultValue={geselecteerd.joined_clan_at ?? ""} className="veld" />
            </div>
            <div>
              <label className="label" htmlFor="rank">Rank</label>
              <select id="rank" name="current_rank" defaultValue={geselecteerd.current_rank ?? ""} className="veld">
                {tiers.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm text-tekst">
              <input type="checkbox" name="manual_override" defaultChecked={geselecteerd.manual_override} className="accent-goud" />
              Rank vastzetten (bot past niets meer aan)
            </label>
            <div><Knop>Opslaan</Knop></div>
          </ActieFormulier>
          <p className="mt-3 text-hulp text-tekst-3">
            Een rankwijziging komt in de rankgeschiedenis en de bot zet de Discord-rol binnen een minuut om.
            Ken de rank ook in-game toe.
          </p>
        </Kaart>
      )}

      <Zoekbalk placeholder="Zoek op RSN (ook oude namen) of Discord-naam" waarden={filterParams} aantal={gefilterd.length}
        totaal={leden.length} eenheid="leden" filters={[
          { naam: "status", label: "Status", opties: Object.entries(STATUS).map(([k, v]) => ({ waarde: k, label: v.label })) },
          { naam: "rank", label: "Rank", opties: tiers.map((t) => ({ waarde: t.name, label: t.name })) },
          { naam: "dagen", label: "Diensttijd", opties: [
            { waarde: "<30", label: "Korter dan 30 dagen" }, { waarde: "30-90", label: "30 tot 90 dagen" },
            { waarde: "91-365", label: "3 maanden tot 1 jaar" }, { waarde: ">365", label: "Langer dan 1 jaar" }] },
          { naam: "discord", label: "Discord", opties: [{ waarde: "ja", label: "Gekoppeld" }, { waarde: "nee", label: "Niet gekoppeld" }] },
          { naam: "vast", label: "Rank vast", opties: [{ waarde: "ja", label: "Vastgezet" }, { waarde: "nee", label: "Automatisch" }] },
          { naam: "niveau", label: "Niveau", opties: NIVEAUS.map((n) => ({ waarde: n.niveau, label: n.label })) },
        ]} />

      <Kaart>
        {gesorteerd.length > MAX_RIJEN && (
          <p className="mb-3 text-hulp text-let-op">
            Je ziet de eerste {MAX_RIJEN} van {gesorteerd.length} leden. Zoek of filter om de rest te vinden.
          </p>
        )}
        <Tabel koppen={["RSN", "Niveau", "Rank", "Join-datum", "Dagen", "Volgende rank", "Discord", "Status"]} leeg={!gesorteerd.length}
          leegTekst="Geen leden gevonden. Pas je zoekopdracht of filters aan." sorteer={kolomSortering}>
          {gesorteerd.slice(0, MAX_RIJEN).map((l) => {
            const volgende = volgendeRankup(l, tiers);
            return (
              <tr key={l.id} className={l.id === bewerk ? "bg-goud/5" : undefined}>
                <td>
                  {(() => {
                    const pl = popup(l.id, l.rsn, l.current_rank);
                    return pl ? <LidPopup lid={pl}>{l.rsn ?? "?"}</LidPopup> : <span className="font-medium">{l.rsn ?? "?"}</span>;
                  })()}
                  {oudeNamen.get(l.id)?.length ? (
                    <div className="text-hulp text-tekst-3">was {oudeNamen.get(l.id)![0].oude_rsn}</div>
                  ) : null}
                  <Link href={`/leden?${new URLSearchParams({ ...filterParams, bewerk: l.id })}`}
                    className="ml-2 text-hulp text-tekst-3 hover:text-white">bewerk</Link>
                </td>
                <td>{niveaus.get(l.id) ? <NiveauBadge niveau={niveaus.get(l.id)!.niveau} eigen={!!niveaus.get(l.id)!.eigen} /> : "—"}</td>
                <td>{l.current_rank ?? "—"}{l.manual_override && <Lock role="img" aria-label="vastgezet" className="ml-1.5 inline size-3.5 text-tekst-3" />}</td>
                <td className="whitespace-nowrap">{l.joined_clan_at ? toonTijd(`${l.joined_clan_at}T12:00:00Z`, "datum") : "onbekend"}</td>
                <td>{l.joined_clan_at ? dagenTussen(l.joined_clan_at, vandaag) : "—"}</td>
                <td className="whitespace-nowrap text-tekst-2">
                  {volgende ? `${volgende.rank} op ${toonTijd(`${volgende.datum}T12:00:00Z`, "datum")}` : "—"}
                </td>
                <td className="text-tekst-2">{l.discord_name ?? (l.discord_id ? "gekoppeld" : "—")}</td>
                <td><Badge soort={STATUS[l.status]?.soort}>{STATUS[l.status]?.label ?? l.status}</Badge></td>
              </tr>
            );
          })}
        </Tabel>
      </Kaart>
      </>)}
    </>
  );
}

/** Tabblad Niveaus: waarop het niveau is gebaseerd, en per lid de cijfers. Klik op een naam voor de popup. */
function Niveaus({ lijst, leden }: { lijst: Kandidaat[]; leden: { id: string; rsn: string | null; current_rank: string | null }[] }) {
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
          <li className="rounded-lg border border-goud/30 bg-goud/5 p-3">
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
          Weet je het beter? Klik op een naam en kies een eigen niveau; dat wint altijd. Binnen een niveau verdeelt de bingo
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
            const pl: PopupLid = { ...k, rsn: l?.rsn ?? k.naam, rank: l?.current_rank ?? null };
            return (
              <tr key={k.member_id}>
                <td><LidPopup lid={pl}>{pl.rsn}</LidPopup></td>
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

const NAAM_BRON: Record<string, string> = { sync: "gezien bij WOM-sync", wom: "Wise Old Man", staff: "staff" };

/** Tabblad Naamwijzigingen: alle bekende RSN-wijzigingen, nieuwste eerst. */
function Namen({ namen, leden }: { namen: data.Naamwijziging[]; leden: { id: string; rsn: string | null }[] }) {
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
            <td className="font-medium text-white">{n.nieuwe_rsn}</td>
            <td>{huidig.get(n.member_id) ?? "—"}</td>
            <td className="text-hulp text-tekst-3">{NAAM_BRON[n.bron] ?? n.bron}</td>
          </tr>
        ))}
      </Tabel>
    </Kaart>
  );
}
