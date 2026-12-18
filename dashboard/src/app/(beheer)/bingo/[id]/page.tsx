import { ExternalLink, ImageOff, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BingoStatus, InzendingStatusBadge, KaartRaster } from "@/components/Bingo";
import { Kaart, LegeStaat, Melding, PaginaKop, Tabel } from "@/components/ui";
import {
  beoordeel, bingoActie, slaBingoOp, slaTeamOp, slaVakjesOp, verwijderBingo, verwijderTeam,
} from "@/lib/acties-bingo";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import {
  MAX_GROOTTE, MIN_GROOTTE, afgevinkt, ranglijst, startProblemen, vakjesAlsTekst, voortgangTekst,
  type BingoTeam, type BingoVakje, type Inzending,
} from "@/lib/domein/bingo";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "PvM-bingo" };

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
        <div>
          <label className="label" htmlFor={`vakje-${inz.id}`}>Vakje</label>
          <select id={`vakje-${inz.id}`} name="vakje_id" defaultValue={inz.vakje_id ?? ""} className="veld">
            <option value="">Kies een vakje…</option>
            {vakjes.map((v) => <option key={v.id} value={v.id}>{v.positie + 1}. {v.naam}</option>)}
          </select>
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
        <div className="flex flex-wrap gap-2">
          <Knop naam="besluit" waarde="goed">Goedkeuren</Knop>
          <Knop naam="besluit" waarde="fout" variant="secundair">Afkeuren</Knop>
        </div>
      </ActieFormulier>
    </li>
  );
}

export default async function BingoDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ team?: string }>;
}) {
  await vereisBeheerder();
  const [{ id }, { team: teamParam }] = await Promise.all([params, searchParams]);
  const [detail, inst] = await Promise.all([data.bingoDetail(id), data.instellingen()]);
  if (!detail) notFound();
  const { bingo, vakjes, teams, inzendingen, screenshots } = detail;

  const teBeoordelen = inzendingen.filter((i) => i.status === "twijfel").reverse();
  const stand = ranglijst(bingo.grootte, teams, vakjes, inzendingen);
  const team = teams.find((t) => t.id === teamParam) ?? stand[0]?.team;
  const problemen = startProblemen(bingo, vakjes, teams);
  const vakjeNaam = new Map(vakjes.map((v) => [v.id, v.naam]));
  const teamNaam = new Map(teams.map((t) => [t.id, t.naam]));
  const groottes = Array.from({ length: MAX_GROOTTE - MIN_GROOTTE + 1 }, (_, i) => MIN_GROOTTE + i);

  return (
    <>
      <div className="mb-2 text-sm"><Link href="/bingo" className="text-tekst-3 hover:text-white">← Alle bingo&apos;s</Link></div>
      <PaginaKop titel={bingo.titel}
        uitleg={bingo.status === "concept"
          ? "Vul de kaart en de teams en start de bingo. De bot plaatst dan de kaarten in #bingo."
          : "Screenshots in #bingo worden automatisch gelezen. Klik op een vakje om het met de hand aan of uit te vinken."}>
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
        <Melding soort="waarschuwing">PvM-bingo staat uit bij Instellingen; de bot verwerkt nu geen screenshots.</Melding>
      )}
      {bingo.status !== "afgelopen" && !inst.channel_bingo && (
        <Melding soort="waarschuwing">
          Er is nog geen #bingo-kanaal ingesteld (<Link href="/instellingen" className="underline">Instellingen</Link>).
        </Melding>
      )}

      {teBeoordelen.length > 0 && (
        <Kaart titel={`Te beoordelen (${teBeoordelen.length})`} uitleg="De AI twijfelde. Kies het juiste vakje en keur goed, of keur af. De bot antwoordt onder de screenshot in Discord." className="mb-6">
          <ul className="grid gap-4">
            {teBeoordelen.map((i) => (
              <Beoordelen key={i.id} inz={i} bingoId={bingo.id} vakjes={vakjes} teams={teams} url={screenshots[i.id]} />
            ))}
          </ul>
        </Kaart>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Kaart titel={team ? `Kaart van team ${team.naam}` : "Kaart"}
          uitleg={team ? voortgangTekst(stand.find((s) => s.team.id === team.id)!.voortgang) : undefined}>
          {teams.length > 1 && (
            <nav aria-label="Kies een team" className="mb-4 flex flex-wrap gap-2">
              {teams.map((t) => (
                <Link key={t.id} href={`/bingo/${bingo.id}?team=${t.id}`} aria-current={t.id === team?.id ? "page" : undefined}
                  className={`rounded-full border px-3 py-1 text-sm ${t.id === team?.id ? "border-goud bg-goud/10 text-goud-licht" : "border-paneel-rand text-tekst hover:text-white"}`}>
                  {t.naam}
                </Link>
              ))}
            </nav>
          )}
          {team && vakjes.length ? (
            <KaartRaster bingoId={bingo.id} teamId={team.id} grootte={bingo.grootte} vakjes={vakjes}
              af={afgevinkt(inzendingen, team.id)} bewerkbaar={bingo.status === "actief"} />
          ) : <LegeStaat>Vul eerst de drops in (hieronder).</LegeStaat>}
        </Kaart>

        <Kaart titel="Stand" className="xl:self-start">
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
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Kaart titel="Drops op de kaart" uitleg={`Eén drop per regel, rij voor rij (${bingo.grootte * bingo.grootte} in totaal). Andere namen na een |, bv. "Twisted bow | tbow". Gebruik de itemnaam van de wiki: dan krijgt het vakje een icoon.`}>
          <ActieFormulier actie={slaVakjesOp} className="space-y-3">
            <input type="hidden" name="id" value={bingo.id} />
            <textarea name="vakjes" rows={Math.min(16, Math.max(8, bingo.grootte * bingo.grootte))} defaultValue={vakjesAlsTekst(vakjes)}
              aria-label="Drops, één per regel" placeholder={"Twisted bow | tbow\nTanzanite fang\nDragon warhammer | dwh"}
              className="veld font-mono text-xs leading-relaxed" disabled={bingo.status === "afgelopen"} />
            {bingo.status !== "afgelopen" && <Knop>Drops opslaan</Knop>}
          </ActieFormulier>
        </Kaart>

        <div className="flex flex-col gap-6">
          <Kaart titel="Teams" uitleg="Leden horen bij een team via de Discord-rol, of via /bingo team in Discord. Met één team hoort iedereen erbij.">
            <ul className="flex flex-col gap-3">
              {teams.map((t) => (
                <li key={t.id} className="rounded-lg border border-paneel-rand p-3">
                  <ActieFormulier actie={slaTeamOp} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                    <input type="hidden" name="id" value={t.id} />
                    <input type="hidden" name="bingo_id" value={bingo.id} />
                    <div><label className="label" htmlFor={`naam-${t.id}`}>Naam</label>
                      <input id={`naam-${t.id}`} name="naam" defaultValue={t.naam} maxLength={40} required className="veld" /></div>
                    <div><label className="label" htmlFor={`rol-${t.id}`}>Discord-rol-ID</label>
                      <input id={`rol-${t.id}`} name="rol_id" defaultValue={t.rol_id ?? ""} inputMode="numeric" placeholder="optioneel" className="veld" /></div>
                    <Knop variant="secundair">Opslaan</Knop>
                  </ActieFormulier>
                  <div className="mt-2 flex items-center justify-between gap-2 text-hulp text-tekst-3">
                    <span>{t.leden.length ? `${t.leden.length} ${t.leden.length === 1 ? "lid" : "leden"} toegevoegd via /bingo team` : "Nog niemand toegevoegd via /bingo team"}</span>
                    {teams.length > 1 && (
                      <ActieFormulier actie={verwijderTeam}>
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="bingo_id" value={bingo.id} />
                        <button type="submit" className="text-fout hover:text-fout">Verwijderen</button>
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
                <div><label className="label" htmlFor="nieuw-rol">Discord-rol-ID</label>
                  <input id="nieuw-rol" name="rol_id" inputMode="numeric" placeholder="optioneel" className="veld" /></div>
                <Knop>Toevoegen</Knop>
              </ActieFormulier>
            )}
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

      <Kaart titel="Inzendingen" className="mt-6">
        <Tabel koppen={["Wanneer", "Wie", "Team", "Vakje", "Status", "Toelichting", ""]} leeg={!inzendingen.length}
          leegTekst="Nog geen screenshots ingediend.">
          {inzendingen.slice(0, 100).map((i) => (
            <tr key={i.id}>
              <td className="whitespace-nowrap text-tekst-2">{toonTijd(i.created_at, "kort")}</td>
              <td className="font-medium">{i.naam ?? "—"}{i.bron === "handmatig" && <div className="text-xs font-normal text-tekst-3">met de hand</div>}</td>
              <td className="text-tekst-2">{(i.team_id && teamNaam.get(i.team_id)) ?? "—"}</td>
              <td>{(i.vakje_id && vakjeNaam.get(i.vakje_id)) ?? "—"}</td>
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
    </>
  );
}
