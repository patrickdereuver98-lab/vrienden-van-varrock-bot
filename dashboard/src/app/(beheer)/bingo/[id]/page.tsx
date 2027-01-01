import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { Opzet } from "./Opzet";
import { AiTeller } from "@/components/AiTeller";
import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BingoStatus, InzendingStatusBadge, KaartRaster } from "@/components/Bingo";
import { Kaart, LegeStaat, Melding, PaginaKop, Tabbladen, Tabel, type Tab } from "@/components/ui";
import { Zoekbalk } from "@/components/Zoekbalk";
import { BingoVelden } from "@/components/nakijken/BingoVelden";
import { SnelLink } from "@/components/SnelLink";
import { beoordeel, bingoActie } from "@/lib/acties-bingo";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { heeftKanalen, itemsVan, ranglijst, tegelStanden, voortgangTekst } from "@/lib/domein/bingo";
import { toonTijd } from "@/lib/domein/tijd";
import { icoonUrl } from "@/lib/domein/wiki";
import { bevatAlles, eenVan, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "PvM-bingo" };

const MEDAILLE: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };

export default async function BingoDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ team?: string; tab?: string; q?: string; status?: string; inzteam?: string; stap?: string; herzie?: string }>;
}) {
  await vereisBeheerder();
  const [{ id }, zoekParams] = await Promise.all([params, searchParams]);
  const { team: teamParam, tab: tabParam, stap: stapParam } = zoekParams;
  const [detail, inst] = await Promise.all([data.bingoDetail(id), data.instellingen()]);
  if (!detail) notFound();
  const { bingo, vakjes, teams, inzendingen, goedgekeurd, screenshots, achtergrond } = detail;
  const bekend = achtergrond ? new Map<string, string>() : await data.itemIconen(vakjes.map((v) => itemsVan(v)[0]?.naam ?? ""));
  const iconen = Object.fromEntries(vakjes.flatMap((v) => {
    const url = icoonUrl(bekend.get((itemsVan(v)[0]?.naam ?? "").toLowerCase()));
    return url ? [[v.id, url]] : [];
  }));

  const teBeoordelen = inzendingen.filter((i) => i.status === "twijfel").reverse();
  const stand = ranglijst(bingo.grootte, teams, vakjes, goedgekeurd);
  const team = teams.find((t) => t.id === teamParam) ?? stand[0]?.team;
  const vakjeNaam = new Map(vakjes.map((v) => [v.id, `${v.positie + 1}. ${v.naam}`]));
  const teamNaam = new Map(teams.map((t) => [t.id, t.naam]));
  const concept = bingo.status === "concept";
  // Oude links naar het tabblad Beoordelen.
  if (tabParam === "beoordelen") redirect(`/nakijken?van=${bingo.id}`);
  // Voor de start is er alleen de opzet, in stappen.
  const tabs: Tab[] = concept ? [{ sleutel: "opzet", label: "Opzet" }] : [
    { sleutel: "kaart", label: "Kaart en stand" },
    { sleutel: "inzendingen", label: "Inzendingen" },
    { sleutel: "opzet", label: "Opzet" },
  ];
  const standaard = concept ? "opzet" : "kaart";
  const tab = tabs.some((t) => t.sleutel === tabParam) ? tabParam! : standaard;
  const metKanalen = teams.some(heeftKanalen);

  return (
    <>
      <PaginaKop titel={bingo.titel} soort="BINGO" terug={{ href: "/events", label: "Alle events" }}
        uitleg={bingo.status === "concept"
          ? "Loop de stappen van links naar rechts door. Je kunt altijd terug om iets te veranderen."
          : `Screenshots in ${metKanalen ? "de inleverkanalen" : "#bingo"} worden automatisch gelezen. Bij Kaart en stand vink je een vakje met de hand aan of uit.`}>
        <div className="flex flex-wrap items-center gap-2">
          <BingoStatus status={bingo.status} />
          {bingo.status === "actief" && <AiTeller inst={inst} />}
          {bingo.status === "actief" && (
            <ActieFormulier actie={bingoActie} className="flex gap-2">
              <input type="hidden" name="id" value={bingo.id} />
              <Knop naam="actie" waarde="kaarten" variant="secundair" bevestig={{
                vraag: "Kaarten opnieuw in Discord plaatsen?", uitleg: "De bot plaatst binnen een minuut de kaarten in Discord.",
                ja: "Plaatsen", nee: "Niet doen",
              }}>Kaarten in Discord plaatsen</Knop>
              <Knop naam="actie" waarde="stop" variant="gevaar" bevestig={{
                vraag: `${bingo.titel} stoppen?`,
                uitleg: "De bot verwerkt daarna geen nieuwe screenshots meer. Een gestopte bingo kun je niet opnieuw starten.",
                ja: "Bingo stoppen", nee: "Laten lopen",
              }}>Stoppen</Knop>
            </ActieFormulier>
          )}
        </div>
      </PaginaKop>

      {bingo.status === "actief" && inst.feature_bingo === false && (
        <Melding soort="waarschuwing">PvM-bingo staat uit bij Events &gt; Instellingen; de bot verwerkt nu geen screenshots.</Melding>
      )}
      {bingo.status === "actief" && !inst.channel_bingo && (
        <Melding soort="waarschuwing">
          Er is nog geen #bingo-kanaal ingesteld (<SnelLink href="/instellingen?tab=kanalen" className="underline">Instellingen</SnelLink>).
        </Melding>
      )}

      {bingo.status === "actief" && !!teBeoordelen.length && (
        <Melding soort="waarschuwing">
          {teBeoordelen.length === 1 ? "1 screenshot wacht" : `${teBeoordelen.length} screenshots wachten`} op nakijken.{" "}
          <SnelLink href={`/nakijken?van=${bingo.id}`} className="font-semibold underline">Nakijken</SnelLink>
        </Melding>
      )}

      {/* Gestopt of afgelopen: nakijken telt niet meer, maar staff kan nog zien wat er lag. */}
      {bingo.status !== "actief" && !!teBeoordelen.length && (
        <Melding soort="info">
          {teBeoordelen.length === 1 ? "1 screenshot is" : `${teBeoordelen.length} screenshots zijn`} niet nagekeken.{" "}
          <SnelLink href={`/bingo/${bingo.id}?tab=inzendingen&status=twijfel`} className="font-semibold underline">Bekijken</SnelLink>
        </Melding>
      )}

      {!concept && <Tabbladen tabs={tabs} actief={tab} basis={`/bingo/${bingo.id}`} standaard={standaard}
        extra={teamParam && tab === "kaart" ? { team: teamParam } : {}} label="Onderdelen van de bingo" />}

      {tab === "kaart" && (
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Kaart titel={team ? `Kaart van ${/^team\b/i.test(team.naam) ? "" : "team "}${team.naam}` : "Kaart"}
          uitleg={team ? voortgangTekst(stand.find((s) => s.team.id === team.id)!.voortgang) : undefined}>
          {teams.length > 1 && (
            <nav aria-label="Kies een team" className="mb-4 flex flex-wrap gap-2">
              {teams.map((t) => (
                <SnelLink key={t.id} href={`/bingo/${bingo.id}?tab=kaart&team=${t.id}`} scroll={false} aria-current={t.id === team?.id ? "page" : undefined}
                  className={`rounded-full border px-3 py-1 text-sm max-sm:flex max-sm:min-h-10 max-sm:items-center ${t.id === team?.id ? "border-merk bg-goud-zacht text-merk" : "border-paneel-rand text-tekst hover:text-tekst"}`}>
                  {t.naam}
                </SnelLink>
              ))}
            </nav>
          )}
          {team && vakjes.length ? (
            <KaartRaster bingoId={bingo.id} teamId={team.id} grootte={bingo.grootte} vakjes={vakjes}
              standen={tegelStanden(vakjes, goedgekeurd, team.id)} bewerkbaar={bingo.status === "actief"} iconen={iconen}
              achtergrond={achtergrond ? { url: achtergrond, kop: bingo.achtergrond_kop } : null} />
          ) : <LegeStaat>Nog geen tegels. Vul ze in bij <SnelLink href={`/bingo/${bingo.id}?tab=opzet`} className="underline">Opzet</SnelLink>.</LegeStaat>}
        </Kaart>

        {bingo.uitslag?.length ? (
          <Kaart titel="Eindstand" className="xl:self-start"
            uitleg={bingo.geeindigd_op ? `Afgelopen ${toonTijd(bingo.geeindigd_op, "kort")}. Zo staat hij in de geschiedenis.` : undefined}>
            <ol className="flex flex-col gap-3">
              {bingo.uitslag.map((r) => (
                <li key={r.team} className="text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium text-tekst">{MEDAILLE[r.plek] ?? `${r.plek}.`} {r.team}</span>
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
                  <span className="font-medium text-tekst">{i + 1}. {t.naam}</span>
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
        // Na de eindstand telt een besluit niet meer.
        const herzien = bingo.status === "actief" ? inzendingen.find((i) => i.id === zoekParams.herzie && i.status !== "nieuw") : undefined;
        return (
      <>
      {herzien && (
        <Kaart titel={`Besluit herzien: ${herzien.naam ?? "onbekend"}`} className="mb-6 max-w-2xl"
          uitleg="De bot antwoordt opnieuw in Discord.">
          {screenshots[herzien.id] && (
            // eslint-disable-next-line @next/next/no-img-element -- tijdelijke Supabase-link
            <img src={screenshots[herzien.id]} alt="Screenshot van de inzending" className="mb-4 max-h-80 w-full rounded-lg bg-black/40 object-contain" />
          )}
          <ActieFormulier key={herzien.id} actie={beoordeel} className="space-y-3">
            <BingoVelden inz={herzien} vakjes={vakjes} teams={teams} />
            <div className="flex flex-wrap gap-2">
              <Knop naam="besluit" waarde="goed">Goedkeuren</Knop>
              <Knop naam="besluit" waarde="fout" variant="secundair">Afkeuren</Knop>
              <SnelLink href={`/bingo/${bingo.id}?${new URLSearchParams(waarden)}`} scroll={false} className="knop-ghost">Sluiten</SnelLink>
            </div>
          </ActieFormulier>
        </Kaart>
      )}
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
              <td className="whitespace-nowrap text-right">
                {bingo.status === "actief" && i.status !== "nieuw" && i.bron !== "handmatig" && (
                  <SnelLink href={`/bingo/${bingo.id}?${new URLSearchParams({ ...waarden, herzie: i.id })}`} className="raak mr-3 text-sm font-semibold text-merk hover:underline">Herzien</SnelLink>
                )}
                {screenshots[i.id] ? (
                  <a href={screenshots[i.id]} target="_blank" rel="noreferrer" className="raak inline-flex items-center gap-1 text-sm text-tekst-2 hover:text-tekst">
                    Screenshot <ExternalLink aria-hidden className="size-3.5" />
                  </a>
                ) : null}
              </td>
            </tr>
          ))}
        </Tabel>
      </Kaart>
      </>
        );
      })()}

      {tab === "opzet" && <Opzet detail={detail} stap={stapParam} feature={inst.feature_bingo !== false} kanaal={!!inst.channel_bingo} />}
    </>
  );
}
