import { Check, ExternalLink, ImageOff, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DiscordKiezer } from "@/components/DiscordKiezer";
import { bevatAlles, eenVan, parseZoek, zoekUitParams } from "@/lib/domein/zoek";
import { Zoekbalk } from "@/components/Zoekbalk";
import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BingoStatus, InzendingStatusBadge, KaartRaster } from "@/components/Bingo";
import { ItemZoeker } from "@/components/ItemZoeker";
import { TeamIndeler } from "@/components/TeamIndeler";
import { Kaart, LegeStaat, Melding, PaginaKop, Tabbladen, Tabel, type Tab } from "@/components/ui";
import {
  beoordeel, bingoActie, leesKaart, slaAchtergrondOp, slaBingoOp, slaTeamOp, slaVakjesOp, verwijderBingo, verwijderTeam,
  wisVoorstel,
} from "@/lib/acties-bingo";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import {
  MAX_GROOTTE, MIN_GROOTTE, eisOmschrijving, itemsVan, ranglijst, startProblemen, tegelStanden, vakjesAlsTekst,
  voortgangTekst,
  type BingoTeam, type BingoVakje, type Inzending,
} from "@/lib/domein/bingo";
import { BOSSES, metricLabel } from "@/lib/domein/osrs";
import { toonTijd } from "@/lib/domein/tijd";
import { bossesOpKaart } from "@/lib/domein/teamindeling";
import { icoonUrl, wikiPagina } from "@/lib/domein/wiki";

export const metadata: Metadata = { title: "PvM-bingo" };

const MEDAILLE: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };

function Screenshot({ url, klein = false }: { url?: string; klein?: boolean }) {
  if (!url) {
    return (
      <div className={`flex items-center justify-center rounded-lg border border-dashed border-paneel-rand text-tekst-3 ${klein ? "size-10" : "h-40 w-full"}`}>
        <ImageOff aria-hidden className="size-4" /><span className="sr-only">geen screenshot</span>
      </div>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="group block overflow-hidden rounded-lg border border-paneel-rand">
      {/* eslint-disable-next-line @next/next/no-img-element -- tijdelijke Supabase-link, geen optimalisatie nodig */}
      <img src={url} alt="Screenshot van de inzending" className={klein ? "size-10 object-cover" : "max-h-72 w-full object-contain bg-black/40 transition group-hover:opacity-90"} />
    </a>
  );
}

/** Voorselectie in "Tegel en item": wat de AI vond, of de hele tegel als die maar één item vraagt. */
function standaardKeuze(inz: Inzending, vakjes: BingoVakje[]): string {
  const vakje = vakjes.find((v) => v.id === inz.vakje_id);
  if (!vakje) return "";
  const eenvoudig = itemsVan(vakje).length === 1 && !eisOmschrijving(vakje);
  return `${vakje.id}::${eenvoudig ? "" : inz.item ?? ""}`;
}

function Beoordelen({ inz, bingoId, vakjes, teams, url }: {
  inz: Inzending; bingoId: string; vakjes: BingoVakje[]; teams: BingoTeam[]; url?: string;
}) {
  const ai = inz.ai;
  return (
    <li className="grid gap-4 rounded-xl border border-paneel-rand bg-paneel-hoog p-4 md:grid-cols-[minmax(0,1fr)_18rem]">
      <Screenshot url={url} />
      <ActieFormulier actie={beoordeel} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={inz.id} />
        <input type="hidden" name="bingo_id" value={bingoId} />
        <div className="text-sm">
          <div className="font-medium text-white">{inz.naam ?? "Onbekend"}</div>
          <div className="text-hulp text-tekst-3">{toonTijd(inz.created_at, "kort")}</div>
        </div>
        <p className="flex gap-2 rounded-lg bg-black/20 px-3 py-2 text-sm text-tekst-2">
          <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-goud" />
          <span>
            {inz.reden}
            {ai?.uitleg && <span className="mt-1 block text-hulp text-tekst-3">AI: “{ai.uitleg}” ({Math.round(ai.zekerheid * 100)}% zeker)</span>}
          </span>
        </p>
        <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
          <div>
            <label className="label" htmlFor={`keuze-${inz.id}`}>Tegel en item</label>
            <select id={`keuze-${inz.id}`} name="keuze" className="veld"
              defaultValue={standaardKeuze(inz, vakjes)}>
              <option value="">Kies een tegel…</option>
              {vakjes.map((v) => {
                const items = itemsVan(v);
                if (items.length === 1 && !eisOmschrijving(v)) {
                  return <option key={v.id} value={`${v.id}::`}>{v.positie + 1}. {v.naam}</option>;
                }
                return (
                  <optgroup key={v.id} label={`${v.positie + 1}. ${v.naam}`}>
                    {items.map((i) => <option key={i.naam} value={`${v.id}::${i.naam}`}>{i.naam}</option>)}
                    <option value={`${v.id}::`}>Hele tegel in één keer af</option>
                  </optgroup>
                );
              })}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`aantal-${inz.id}`}>Aantal</label>
            <input id={`aantal-${inz.id}`} name="aantal" type="number" min={1} max={1000} defaultValue={inz.aantal ?? inz.ai?.aantal ?? 1} className="veld" />
          </div>
        </div>
        {teams.length > 1 && (
          <div>
            <label className="label" htmlFor={`team-${inz.id}`}>Team</label>
            <select id={`team-${inz.id}`} name="team_id" defaultValue={inz.team_id ?? ""} className="veld">
              {teams.map((t) => <option key={t.id} value={t.id}>{t.naam}</option>)}
            </select>
          </div>
        )}
        <input name="reden" maxLength={200} placeholder="Reden bij afkeuren (optioneel)" aria-label="Reden bij afkeuren" className="veld" />
        <input name="les" maxLength={500} placeholder="Les voor de AI (optioneel), bv. kleine wapen-iconen in de kist tellen ook"
          aria-label="Les voor de AI (optioneel)" className="veld" />
        <div className="flex flex-wrap gap-2">
          <Knop naam="besluit" waarde="goed">Goedkeuren</Knop>
          <Knop naam="besluit" waarde="fout" variant="secundair">Afkeuren</Knop>
        </div>
      </ActieFormulier>
    </li>
  );
}

const STAPPEN = [
  { status: "concept", label: "Opzetten" },
  { status: "actief", label: "Loopt" },
  { status: "afgelopen", label: "Afgelopen" },
] as const;

/** Waar de bingo staat: opzetten, loopt of afgelopen. */
function Stappen({ status }: { status: string }) {
  const nu = STAPPEN.findIndex((s) => s.status === status);
  return (
    <ol aria-label="Voortgang van de bingo" className="mb-6 flex items-center gap-2 text-sm">
      {STAPPEN.map((s, i) => (
        <li key={s.status} aria-current={i === nu ? "step" : undefined} className="flex items-center gap-2">
          {i > 0 && <span aria-hidden className={`h-px w-6 sm:w-10 ${i <= nu ? "bg-goud" : "bg-paneel-rand"}`} />}
          <span className={`flex size-6 items-center justify-center rounded-full border text-xs font-semibold ${
            i < nu ? "border-goud bg-goud text-achtergrond" : i === nu ? "border-goud text-goud-licht" : "border-paneel-rand text-tekst-3"}`}>
            {i < nu ? <Check aria-hidden className="size-3.5" /> : i + 1}
          </span>
          <span className={i === nu ? "font-medium text-white" : "text-tekst-2"}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

export default async function BingoDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ team?: string; tab?: string; q?: string; status?: string; inzteam?: string }>;
}) {
  await vereisBeheerder();
  const [{ id }, zoekParams] = await Promise.all([params, searchParams]);
  const { team: teamParam, tab: tabParam } = zoekParams;
  const [detail, inst, rollen] = await Promise.all([data.bingoDetail(id), data.instellingen(), data.serverRollen()]);
  const rolOpties = rollen.map((r) => ({ id: r.id, naam: r.naam }));
  if (!detail) notFound();
  const { bingo, vakjes, teams, inzendingen, screenshots, achtergrond } = detail;
  const bekend = achtergrond ? new Map<string, string>() : await data.itemIconen(vakjes.map((v) => itemsVan(v)[0]?.naam ?? ""));
  const iconen = Object.fromEntries(vakjes.flatMap((v) => {
    const url = icoonUrl(bekend.get((itemsVan(v)[0]?.naam ?? "").toLowerCase()));
    return url ? [[v.id, url]] : [];
  }));

  const teBeoordelen = inzendingen.filter((i) => i.status === "twijfel").reverse();
  const stand = ranglijst(bingo.grootte, teams, vakjes, inzendingen);
  const team = teams.find((t) => t.id === teamParam) ?? stand[0]?.team;
  const problemen = startProblemen(bingo, vakjes, teams);
  const vakjeNaam = new Map(vakjes.map((v) => [v.id, `${v.positie + 1}. ${v.naam}`]));
  const teamNaam = new Map(teams.map((t) => [t.id, t.naam]));
  const tabs: Tab[] = [
    ...(bingo.status !== "concept" ? [{ sleutel: "beoordelen", label: "Beoordelen", teller: teBeoordelen.length }] : []),
    { sleutel: "kaart", label: "Kaart en stand" },
    ...(bingo.status !== "concept" ? [{ sleutel: "inzendingen", label: "Inzendingen" }] : []),
    { sleutel: "opzet", label: "Opzet" },
  ];
  const standaard = bingo.status === "concept" ? "opzet" : teBeoordelen.length ? "beoordelen" : "kaart";
  const tab = tabs.some((t) => t.sleutel === tabParam) ? tabParam! : standaard;
  // Teamindeling: stats van de leden, de bosses van deze kaart en bewaarde WOM-waarden.
  const bossOpties = BOSSES.map((b) => ({ sleutel: b, label: metricLabel(b), pagina: wikiPagina(b) }));
  const [lidRijen, dropNamen] = tab === "opzet" ? await Promise.all([data.lidStats(), data.dropNamen()]) : [[], {}];
  const kaartBosses = bossesOpKaart(vakjes.flatMap((v) => [v.naam, ...itemsVan(v).map((i) => i.naam)]), dropNamen, bossOpties);
  const wom = tab === "opzet" ? (await data.womWaarden(["ehb", "ehp", ...kaartBosses])).waarden : {};
  const groottes = Array.from({ length: MAX_GROOTTE - MIN_GROOTTE + 1 }, (_, i) => MIN_GROOTTE + i);

  return (
    <>
      <div className="mb-2 text-sm"><Link href="/bingo" className="text-tekst-3 hover:text-white">← Alle bingo&apos;s</Link></div>
      <PaginaKop titel={bingo.titel}
        uitleg={bingo.status === "concept"
          ? "Vul de kaart en de teams en start de bingo. De bot plaatst dan de kaarten in #bingo."
          : "Screenshots in #bingo worden automatisch gelezen. Bij Kaart en stand vink je een vakje met de hand aan of uit."}>
        <div className="flex flex-wrap items-center gap-2">
          <BingoStatus status={bingo.status} />
          {bingo.status === "concept" && (
            <ActieFormulier actie={bingoActie}>
              <input type="hidden" name="id" value={bingo.id} />
              <Knop naam="actie" waarde="start" uit={problemen.length > 0}>Bingo starten</Knop>
            </ActieFormulier>
          )}
          {bingo.status === "actief" && (
            <ActieFormulier actie={bingoActie} className="flex gap-2">
              <input type="hidden" name="id" value={bingo.id} />
              <Knop naam="actie" waarde="kaarten" variant="secundair">Kaarten in Discord plaatsen</Knop>
              <Knop naam="actie" waarde="stop" variant="gevaar" bevestig={{
                vraag: `${bingo.titel} stoppen?`,
                uitleg: "De bot verwerkt daarna geen nieuwe screenshots meer. Een gestopte bingo kun je niet opnieuw starten.",
                ja: "Bingo stoppen", nee: "Laten lopen",
              }}>Stoppen</Knop>
            </ActieFormulier>
          )}
        </div>
      </PaginaKop>

      {bingo.status === "concept" && problemen.length > 0 && (
        <Melding soort="info">Nog te doen voor de start: {problemen.join(" ")}</Melding>
      )}
      {bingo.status === "actief" && inst.feature_bingo === false && (
        <Melding soort="waarschuwing">PvM-bingo staat uit bij Events &gt; Instellingen; de bot verwerkt nu geen screenshots.</Melding>
      )}
      {bingo.status !== "afgelopen" && !inst.channel_bingo && (
        <Melding soort="waarschuwing">
          Er is nog geen #bingo-kanaal ingesteld (<Link href="/instellingen?tab=kanalen" className="underline">Instellingen</Link>).
        </Melding>
      )}

      <Stappen status={bingo.status} />

      <Tabbladen tabs={tabs} actief={tab} basis={`/bingo/${bingo.id}`} standaard={standaard}
        extra={teamParam && tab === "kaart" ? { team: teamParam } : {}} label="Onderdelen van de bingo" />

      {tab === "beoordelen" && (
        teBeoordelen.length ? (
          <Kaart titel={`Te beoordelen (${teBeoordelen.length})`} uitleg="De AI twijfelde. Kies de juiste tegel en het item en keur goed, of keur af. De bot antwoordt onder de screenshot in Discord.">
          <ul className="grid gap-4">
            {teBeoordelen.map((i) => (
              <Beoordelen key={i.id} inz={i} bingoId={bingo.id} vakjes={vakjes} teams={teams} url={screenshots[i.id]} />
            ))}
          </ul>
          </Kaart>
        ) : <LegeStaat>Niets te beoordelen. Twijfelt de AI over een screenshot, dan zie je die hier.</LegeStaat>
      )}

      {tab === "kaart" && (
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Kaart titel={team ? `Kaart van team ${team.naam}` : "Kaart"}
          uitleg={team ? voortgangTekst(stand.find((s) => s.team.id === team.id)!.voortgang) : undefined}>
          {teams.length > 1 && (
            <nav aria-label="Kies een team" className="mb-4 flex flex-wrap gap-2">
              {teams.map((t) => (
                <Link key={t.id} href={`/bingo/${bingo.id}?tab=kaart&team=${t.id}`} scroll={false} aria-current={t.id === team?.id ? "page" : undefined}
                  className={`rounded-full border px-3 py-1 text-sm ${t.id === team?.id ? "border-goud bg-goud/10 text-goud-licht" : "border-paneel-rand text-tekst hover:text-white"}`}>
                  {t.naam}
                </Link>
              ))}
            </nav>
          )}
          {team && vakjes.length ? (
            <KaartRaster bingoId={bingo.id} teamId={team.id} grootte={bingo.grootte} vakjes={vakjes}
              standen={tegelStanden(vakjes, inzendingen, team.id)} bewerkbaar={bingo.status === "actief"} iconen={iconen}
              achtergrond={achtergrond ? { url: achtergrond, kop: bingo.achtergrond_kop } : null} />
          ) : <LegeStaat>Nog geen tegels. Vul ze in bij <Link href={`/bingo/${bingo.id}?tab=opzet`} className="underline">Opzet</Link>.</LegeStaat>}
        </Kaart>

        {bingo.uitslag?.length ? (
          <Kaart titel="Eindstand" className="xl:self-start"
            uitleg={bingo.geeindigd_op ? `Afgelopen ${toonTijd(bingo.geeindigd_op, "kort")}. Zo staat hij in de geschiedenis.` : undefined}>
            <ol className="flex flex-col gap-3">
              {bingo.uitslag.map((r) => (
                <li key={r.team} className="text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium text-white">{MEDAILLE[r.plek] ?? `${r.plek}.`} {r.team}</span>
                    <span className="text-right text-tekst-2">{r.vakjes}/{r.totaal} vakjes · {r.lijnen === 1 ? "1 lijn" : `${r.lijnen} lijnen`}</span>
                  </div>
                  {r.topper && <div className="text-hulp text-tekst-3">Meeste drops: {r.topper} ({r.drops} in totaal)</div>}
                </li>
              ))}
            </ol>
          </Kaart>
        ) : (
        <Kaart titel="Stand" className="xl:self-start"
          uitleg={bingo.status === "actief" ? "Het live scorebord in #bingo werkt zichzelf binnen een minuut bij." : undefined}>
          {stand.length ? (
            <ol className="flex flex-col gap-3">
              {stand.map(({ team: t, voortgang }, i) => (
                <li key={t.id} className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium text-white">{i + 1}. {t.naam}</span>
                  <span className="text-right text-tekst-2">{voortgangTekst(voortgang)}</span>
                </li>
              ))}
            </ol>
          ) : <LegeStaat>Nog geen teams.</LegeStaat>}
        </Kaart>
        )}
      </div>
      )}

      {tab === "inzendingen" && (() => {
        const z = parseZoek(zoekUitParams({ q: zoekParams.q, status: zoekParams.status }, ["status"]), ["status"]);
        const gefilterd = inzendingen.filter((i) => bevatAlles(z.tekst, [i.naam, i.item, i.reden, i.vakje_id ? vakjeNaam.get(i.vakje_id) : null])
          && eenVan(z.filters.status, i.status) && (!zoekParams.inzteam || i.team_id === zoekParams.inzteam));
        const waarden = Object.fromEntries(Object.entries({ tab: "inzendingen", q: zoekParams.q, status: zoekParams.status, inzteam: zoekParams.inzteam })
          .filter(([, v]) => v)) as Record<string, string>;
        return (
      <Kaart titel="Inzendingen" uitleg={gefilterd.length > 200 ? "Je ziet de nieuwste 200; zoek of filter om verder te kijken." : undefined}>
        <Zoekbalk placeholder="Zoek op naam, item of vakje" waarden={waarden} aantal={gefilterd.length} totaal={inzendingen.length}
          eenheid="screenshots" filters={[
            { naam: "status", label: "Status", opties: [
              { waarde: "goedgekeurd", label: "Goedgekeurd" }, { waarde: "twijfel", label: "Te beoordelen" },
              { waarde: "afgekeurd", label: "Afgekeurd" }, { waarde: "nieuw", label: "Wordt gelezen" }] },
            ...(teams.length > 1 ? [{ naam: "inzteam", label: "Team", opties: teams.map((t) => ({ waarde: t.id, label: t.naam })) }] : []),
          ]} />
        <Tabel koppen={["Wanneer", "Wie", "Team", "Vakje", "Status", "Toelichting", ""]} leeg={!gefilterd.length}
          leegTekst={inzendingen.length ? "Geen screenshots gevonden. Pas je zoekopdracht aan." : "Nog geen screenshots ingediend."}>
          {gefilterd.slice(0, 200).map((i) => (
            <tr key={i.id}>
              <td className="whitespace-nowrap text-tekst-2">{toonTijd(i.created_at, "kort")}</td>
              <td className="font-medium">{i.naam ?? "—"}{i.bron === "handmatig" && <div className="text-xs font-normal text-tekst-3">met de hand</div>}</td>
              <td className="text-tekst-2">{(i.team_id && teamNaam.get(i.team_id)) ?? "—"}</td>
              <td>{(i.vakje_id && vakjeNaam.get(i.vakje_id)) ?? "—"}
                {i.item && <div className="text-hulp text-tekst-3">{i.aantal > 1 ? `${i.aantal}x ` : ""}{i.item}</div>}</td>
              <td><InzendingStatusBadge status={i.status} /></td>
              <td className="max-w-md text-tekst-2">{i.reden ?? "—"}{i.beoordeeld_door && i.beoordeeld_door !== "AI" && <div className="text-hulp text-tekst-3">door {i.beoordeeld_door}</div>}</td>
              <td className="text-right">
                {screenshots[i.id] ? (
                  <a href={screenshots[i.id]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-tekst-2 hover:text-white">
                    Screenshot <ExternalLink aria-hidden className="size-3.5" />
                  </a>
                ) : null}
              </td>
            </tr>
          ))}
        </Tabel>
      </Kaart>
        );
      })()}

      {tab === "opzet" && (
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          {bingo.voorstel && bingo.status !== "afgelopen" && (
            <Kaart titel="Voorstel van de AI" uitleg="Gemini las deze tegels uit het kaartplaatje. Kijk vooral de regels met '# controleren' na: kleine plaatjes worden makkelijk verwisseld. Opslaan vervangt de huidige tegels.">
              <ActieFormulier actie={slaVakjesOp} className="space-y-3">
                <input type="hidden" name="id" value={bingo.id} />
                <input type="hidden" name="voorstel_wissen" value="ja" />
                <textarea name="vakjes" rows={Math.min(16, Math.max(8, bingo.grootte * bingo.grootte))} defaultValue={bingo.voorstel}
                  aria-label="Voorstel voor de tegels" className="veld font-mono text-xs leading-relaxed" />
                <Knop>Voorstel als tegels opslaan</Knop>
              </ActieFormulier>
              <ActieFormulier actie={wisVoorstel} className="mt-2">
                <input type="hidden" name="id" value={bingo.id} />
                <button type="submit" className="text-sm text-tekst-3 hover:text-white">Voorstel weggooien</button>
              </ActieFormulier>
            </Kaart>
          )}
          <Kaart titel="Tegels" uitleg={`Eén tegel per regel, met het nummer van de kaart ervoor (${bingo.grootte * bingo.grootte} in totaal). Zoek items hieronder of typ ze zelf, met de namen van de OSRS Wiki.`}>
            {bingo.status !== "afgelopen" && (
              <ItemZoeker tekstvakId={`tegels-${bingo.id}`} grootte={bingo.grootte}
                bosses={BOSSES.map((b) => ({ waarde: b, label: metricLabel(b) }))} />
            )}
            <ul className="mb-3 grid gap-1 rounded-lg bg-black/20 px-3 py-2 text-hulp text-tekst-2">
              <li><code className="text-tekst">5. 3x Black mask</code>: aantal</li>
              <li><code className="text-tekst">7. Dragon axe / Dragon dagger</code>: een van (Or, Any, Any Piece)</li>
              <li><code className="text-tekst">2. Berserker ring + Archers ring</code>: allemaal nodig (+, Set)</li>
              <li><code className="text-tekst">13. Mix set: Helm A / Helm B + Body A / Body B</code>: titel voor de dubbele punt</li>
              <li><code className="text-tekst">19. Any set: A + B ; C + D</code>: een complete set naar keuze</li>
              <li><code className="text-tekst">Twisted bow | tbow</code>: andere naam; alles na <code className="text-tekst">#</code> is commentaar</li>
            </ul>
            <ActieFormulier actie={slaVakjesOp} className="space-y-3">
              <input type="hidden" name="id" value={bingo.id} />
              <textarea id={`tegels-${bingo.id}`} name="vakjes" rows={Math.min(16, Math.max(8, bingo.grootte * bingo.grootte))} defaultValue={vakjesAlsTekst(vakjes)}
                aria-label="Tegels, één per regel" placeholder={"1. Dragon warhammer\n2. Berserker ring + Archers ring\n3. 3x Black mask"}
                className="veld font-mono text-xs leading-relaxed" disabled={bingo.status === "afgelopen"} />
              {bingo.status !== "afgelopen" && <Knop>Tegels opslaan</Knop>}
            </ActieFormulier>
          </Kaart>

          <Kaart titel="Kaartplaatje" uitleg="Optioneel. Upload je eigen bingokaart; de bot tekent de voortgang er dan overheen, en Gemini kan de tegels voor je voorstellen.">
            {achtergrond && (
              // eslint-disable-next-line @next/next/no-img-element -- tijdelijke Supabase-link
              <img src={achtergrond} alt="Geüpload kaartplaatje" className="mb-3 max-h-80 rounded-lg border border-paneel-rand object-contain" />
            )}
            <ActieFormulier actie={slaAchtergrondOp} className="space-y-3">
              <input type="hidden" name="id" value={bingo.id} />
              <div><label className="label" htmlFor="b-plaatje">{achtergrond ? "Ander plaatje" : "Plaatje"} (PNG, JPG of WebP, max. 3,5 MB)</label>
                <input id="b-plaatje" name="plaatje" type="file" accept="image/png,image/jpeg,image/webp" className="veld" /></div>
              <label className="flex items-start gap-3 text-sm text-tekst">
                <input type="checkbox" name="kop" defaultChecked={achtergrond ? bingo.achtergrond_kop : true} className="mt-0.5 size-4 accent-[var(--color-goud)]" />
                <span>Bovenaan staat een kopregel (bv. B I N G O)<span className="block text-hulp text-tekst-3">Dan telt de bovenste rij niet als tegels.</span></span>
              </label>
              <Knop variant="secundair">{achtergrond ? "Opslaan" : "Uploaden"}</Knop>
            </ActieFormulier>
            {achtergrond && (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-paneel-rand pt-4">
                <ActieFormulier actie={leesKaart}>
                  <input type="hidden" name="id" value={bingo.id} />
                  <Knop variant="secundair"><Sparkles aria-hidden className="size-4" />Tegels laten voorstellen door AI</Knop>
                </ActieFormulier>
                <ActieFormulier actie={slaAchtergrondOp}>
                  <input type="hidden" name="id" value={bingo.id} />
                  <Knop naam="actie" waarde="verwijder" variant="gevaar" bevestig={{
                    vraag: "Kaartplaatje verwijderen?",
                    uitleg: "De bot tekent de kaart daarna weer zelf. De tegels blijven staan.",
                    ja: "Plaatje verwijderen", nee: "Bewaren",
                  }}>Plaatje verwijderen</Knop>
                </ActieFormulier>
              </div>
            )}
          </Kaart>
        </div>

        <div className="flex flex-col gap-6">
          <Kaart titel="Teams" uitleg="Leden horen bij een team via Teamleden hieronder, /bingo team in Discord, of de Discord-rol. Met één team hoort iedereen erbij.">
            <ul className="flex flex-col gap-3">
              {teams.map((t) => (
                <li key={t.id} className="rounded-lg border border-paneel-rand p-3">
                  <ActieFormulier actie={slaTeamOp} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                    <input type="hidden" name="id" value={t.id} />
                    <input type="hidden" name="bingo_id" value={bingo.id} />
                    <div><label className="label" htmlFor={`naam-${t.id}`}>Naam</label>
                      <input id={`naam-${t.id}`} name="naam" defaultValue={t.naam} maxLength={40} required className="veld" /></div>
                    <div><label className="label" htmlFor={`rol-${t.id}`}>Discord-rol</label>
                      <DiscordKiezer id={`rol-${t.id}`} naam="rol_id" soort="rol" waarde={t.rol_id} opties={rolOpties} leeg="Geen rol" /></div>
                    <Knop variant="secundair">Opslaan</Knop>
                  </ActieFormulier>
                  <div className="mt-2 flex items-center justify-between gap-2 text-hulp text-tekst-3">
                    <span>{t.leden.length ? `${t.leden.length} ${t.leden.length === 1 ? "lid" : "leden"} (zie Teamleden)` : "Nog geen leden; voeg ze toe bij Teamleden of via /bingo team"}</span>
                    {teams.length > 1 && (
                      <ActieFormulier actie={verwijderTeam}>
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="bingo_id" value={bingo.id} />
                        <Knop variant="gevaar" klein bevestig={{
                          vraag: `${t.naam} verwijderen?`,
                          uitleg: "Leden van dit team horen daarna bij geen team meer. Dit kun je niet terugdraaien.",
                          ja: "Team verwijderen", nee: "Bewaren",
                        }}>Verwijderen</Knop>
                      </ActieFormulier>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {bingo.status !== "afgelopen" && (
              <ActieFormulier actie={slaTeamOp} className="mt-4 grid gap-2 border-t border-paneel-rand pt-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <input type="hidden" name="bingo_id" value={bingo.id} />
                <div><label className="label" htmlFor="nieuw-team">Nieuw team</label>
                  <input id="nieuw-team" name="naam" maxLength={40} required placeholder="bv. Team Rood" className="veld" /></div>
                <div><label className="label" htmlFor="nieuw-rol">Discord-rol</label>
                  <DiscordKiezer id="nieuw-rol" naam="rol_id" soort="rol" opties={rolOpties} leeg="Geen rol" /></div>
                <Knop>Toevoegen</Knop>
              </ActieFormulier>
            )}
          </Kaart>

          <Kaart titel="Teamleden" uitleg="Zoek leden of plak de inschrijflijst, en laat ze eerlijk verdelen: elk team krijgt evenveel beginners, midgamers en endgamers. Het niveau weegt combat, totaal level, EHP, EHB en de KC op de bosses van deze kaart.">
            <TeamIndeler key={teams.map((t) => `${t.id}:${t.leden.join(",")}`).join("|")} bingoId={bingo.id}
              teams={teams.map((t) => ({ id: t.id, naam: t.naam, leden: t.leden }))} rijen={lidRijen} wom={wom}
              kaartBosses={kaartBosses} bossOpties={bossOpties.map(({ sleutel, label }) => ({ sleutel, label }))}
              bewerkbaar={bingo.status !== "afgelopen"} />
          </Kaart>

          <Kaart titel="Instellingen">
            <ActieFormulier actie={slaBingoOp} className="space-y-4">
              <input type="hidden" name="id" value={bingo.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label className="label" htmlFor="b-titel">Titel</label>
                  <input id="b-titel" name="titel" defaultValue={bingo.titel} maxLength={80} required className="veld" /></div>
                <div><label className="label" htmlFor="b-grootte">Kaart</label>
                  <select id="b-grootte" name="grootte" defaultValue={bingo.grootte} disabled={bingo.status !== "concept"} className="veld">
                    {groottes.map((g) => <option key={g} value={g}>{g} × {g}</option>)}
                  </select></div>
              </div>
              <label className="flex items-start gap-3 text-sm text-tekst">
                <input type="checkbox" name="automatisch" defaultChecked={bingo.automatisch} className="mt-0.5 size-4 accent-[var(--color-goud)]" />
                <span>AI mag zelf afvinken<span className="block text-hulp text-tekst-3">Uit: elke screenshot komt bij Te beoordelen.</span></span>
              </label>
              <div><label className="label" htmlFor="b-drempel">Minimale zekerheid van de AI (%)</label>
                <input id="b-drempel" name="drempel" type="number" min={50} max={100} step={5} defaultValue={Math.round(bingo.drempel * 100)} className="veld max-w-32" /></div>
              <Knop variant="secundair">Opslaan</Knop>
            </ActieFormulier>
            {bingo.status !== "actief" && (
              <ActieFormulier actie={verwijderBingo} className="mt-6 border-t border-paneel-rand pt-4">
                <input type="hidden" name="id" value={bingo.id} />
                <Knop variant="gevaar" bevestig={{
                  vraag: `${bingo.titel} verwijderen?`,
                  uitleg: "De kaart, de teams en alle inzendingen gaan weg. Dit kun je niet terugdraaien.",
                  ja: "Bingo verwijderen", nee: "Bewaren",
                }}>Bingo verwijderen</Knop>
              </ActieFormulier>
            )}
          </Kaart>
        </div>
      </div>
      )}
    </>
  );
}
