import { Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

import { DropEventFormulier } from "@/components/DropEventFormulier";
import { EventFormulier } from "@/components/EventFormulier";
import { LiveTop } from "@/components/LiveTop";
import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, LegeStaat, Melding, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { ZijPaneel } from "@/components/ZijPaneel";
import { annuleerEvent } from "@/lib/acties";
import { eventBerichtMetAi } from "@/lib/acties-eventbericht";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import {
  SOORT_OPTIES, STATUS_LABELS, doelVan, liveStandUit, looptEnKomt, prijzenUit, soortKort, statusNu,
} from "@/lib/domein/events";
import { dropStandUit, gpTekst, regelsUit } from "@/lib/domein/drop";
import { metricLabel } from "@/lib/domein/osrs";
import { toonTijd } from "@/lib/domein/tijd";
import { Zoekbalk } from "@/components/Zoekbalk";
import { bevatAlles, eenVan, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Events" };

const STATUS_KLEUR: Record<string, BadgeSoort> = {
  gepland: "info", actief: "goed", uitslag: "waarschuwing", afgelopen: "goud", annuleren: "waarschuwing", geannuleerd: "fout",
};

const SLEUTELS = ["type", "status", "doel"] as const;
const STATUS_ALIAS: Record<string, string> = { bezig: "actief", loopt: "actief", klaar: "afgelopen", open: "gepland" };
type Zoek = {
  q?: string; type?: string; status?: string; tab?: string; nieuw?: string; soort?: string; metric?: string; titel?: string;
  start?: string; drop?: string; template?: string;
};

export default async function EventsPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const q = zoekUitParams(p, SLEUTELS);
  const [events, inst, bingo, templates, dropTwijfel] = await Promise.all([
    data.events(100), data.instellingen(), data.lopendeBingo().catch(() => null), p.drop ? data.eventTemplates() : Promise.resolve([]),
    data.dropTwijfelPerEvent(),
  ]);
  const nakijken = new Map(dropTwijfel.map((d) => [d.id, d.aantal]));
  const { loopt, komt } = looptEnKomt(events);
  const zoek = parseZoek(q, SLEUTELS);
  const gefilterd = events.filter((e) => bevatAlles(zoek.tekst, [e.title, e.metric, doelVan(e), e.type])
    && eenVan(zoek.filters.type, e.type)
    && eenVan(zoek.filters.status, statusNu(e), STATUS_ALIAS)
    && (!zoek.filters.doel || zoek.filters.doel.every((d) => bevatAlles([d], [e.metric, metricLabel(e.metric)]))));

  // De tabbladen staan in de navigatie bovenin.
  const tab = p.tab === "planning" ? "planning" : "lopend";
  const hier = tab === "lopend" ? "/events" : `/events?tab=${tab}`;
  const nieuwHref = `${hier}${hier.includes("?") ? "&" : "?"}nieuw=1`;
  const dropHref = `${hier}${hier.includes("?") ? "&" : "?"}drop=1`;
  const gekozenTemplate = p.template === "leeg" ? null : templates.find((t) => t.id === p.template) ?? templates[0] ?? null;
  const waarden = Object.fromEntries(Object.entries(p).filter(([k, v]) => v && !["nieuw", "soort", "metric", "titel", "start", "drop", "template"].includes(k))) as Record<string, string>;

  return (
    <>
      <PaginaKop titel="Events" uitleg="Alle soorten bij elkaar: losse events, BOTW, SOTW, drop-events (zoals Barrows) en bingo. De bot kondigt een nieuw event binnen een minuut aan; een drop-event start op de starttijd.">
        <Link href={nieuwHref} scroll={false} className="knop-primair"><Plus aria-hidden className="size-4" /> Nieuw event</Link>
      </PaginaKop>
      {inst.feature_events === false && (
        <Melding soort="waarschuwing">
          Eventmeldingen staan uit bij <Link href="/events/instellingen" className="underline">Eventinstellingen</Link>. Nieuwe events worden pas aangekondigd als je ze weer aanzet.
        </Melding>
      )}

      {tab === "lopend" && (loopt.length || bingo ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {bingo && (
            <Kaart titel={bingo.titel} className="flex flex-col" actie={<Badge soort="goud">BINGO</Badge>}
              uitleg={`PvM-bingo · ${bingo.teams} team${bingo.teams === 1 ? "" : "s"}`}>
              <p className="text-sm text-tekst-2">
                {bingo.koploper ? `${bingo.koploper} staat voor met ${bingo.vakjes} van de ${bingo.totaal} vakjes.` : "Nog geen vakjes af."}
              </p>
              <Link href={`/bingo/${bingo.id}`} className="mt-4 text-sm text-goud-licht underline">Naar de bingo</Link>
            </Kaart>
          )}
          {loopt.map((e) => {
            const voorbij = statusNu(e) === "uitslag";
            if (e.type === "DROP") {
              const stand = dropStandUit(e.live_stand);
              const r = regelsUit(e.regels);
              const open = nakijken.get(e.id) ?? 0;
              return (
                <Kaart key={e.id} titel={e.title} className="flex flex-col"
                  actie={open ? <Badge soort="waarschuwing">{open} nakijken</Badge> : voorbij ? <Badge soort="waarschuwing">{STATUS_LABELS.uitslag}</Badge> : undefined}
                  uitleg={`Drop-event · t/m ${toonTijd(e.ends_at, "kort")} · pot ${gpTekst(r.pot_gp)}${r.hoofdprijs_gp ? ` + ${gpTekst(r.hoofdprijs_gp)} hoofdprijs` : ""}`}>
                  {stand.length ? (
                    <ol className="space-y-1 text-sm">
                      {stand.slice(0, 10).map((s) => (
                        <li key={s.positie} className="flex justify-between gap-3">
                          <span className="text-white">{s.positie}. {s.rsn}</span>
                          <span className="text-tekst-2">{s.items} item{s.items === 1 ? "" : "s"} · {gpTekst(s.waarde)}</span>
                        </li>
                      ))}
                    </ol>
                  ) : <p className="text-sm text-tekst-2">Nog geen goedgekeurde drops.</p>}
                  <Link href={`/events/${e.id}`} className={open ? "knop-primair mt-4 self-start" : "mt-4 text-sm text-goud-licht underline"}>
                    {open ? `${open} screenshot${open === 1 ? "" : "s"} nakijken` : "Inzendingen en nakijken"}
                  </Link>
                </Kaart>
              );
            }
            const prijzen = prijzenUit(e.prijzen);
            return (
              <Kaart key={e.id} titel={e.title} className="flex flex-col"
                actie={voorbij ? <Badge soort="waarschuwing">{STATUS_LABELS.uitslag}</Badge> : undefined}
                uitleg={[
                  e.type === "LOS" ? null : e.type, doelVan(e), `t/m ${toonTijd(e.ends_at, "kort")}`,
                  e.metric && !voorbij ? `in Discord elk ${Number(inst.stand_interval_minuten ?? 60)} min bijgewerkt` : null,
                ].filter(Boolean).join(" · ")}>
                {e.metric ? <LiveTop type={e.type} metric={e.metric} stand={liveStandUit(e.live_stand)} bijgewerkt={e.stand_bijgewerkt_op} />
                  : <p className="text-sm text-tekst-2">Zonder boss of skill, dus zonder stand.</p>}
                {prijzen.length > 0 && (
                  <p className="mt-3 text-hulp text-tekst-3">Prijzen: {prijzen.map((p, i) => `${i + 1}. ${p}`).join(" · ")}</p>
                )}
                <Link href={`/events/${e.id}`} className="mt-3 text-sm text-goud-licht underline">Details en aanpassen</Link>
                <details className="mt-auto border-t border-paneel-rand pt-3 [&:not([open])]:mt-4">
                  <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-tekst-2 hover:text-white">
                    <Sparkles aria-hidden className="size-4" /> Extra bericht met AI…
                  </summary>
                  <ActieFormulier actie={eventBerichtMetAi} className="mt-2 grid gap-3">
                    <input type="hidden" name="event_id" value={e.id} />
                    <div>
                      <label className="label" htmlFor={`ai-wens-${e.id}`}>Wens (optioneel)</label>
                      <input id={`ai-wens-${e.id}`} name="wens" maxLength={300} className="veld"
                        placeholder="bv. grappig, noem dat het de laatste dag is" />
                    </div>
                    <div><Knop variant="secundair">Schrijven en plaatsen in #events</Knop></div>
                  </ActieFormulier>
                </details>
              </Kaart>
            );
          })}
        </div>
      ) : (
        <LegeStaat>Er loopt nu geen event. Plan er een met <strong className="text-tekst">Nieuw event</strong>.</LegeStaat>
      ))}

      {tab === "lopend" && komt.length > 0 && (
        <Kaart titel="Binnenkort" className="mt-6">
          <ul className="divide-y divide-paneel-rand/60">
            {komt.map((e) => (
              <li key={e.id} className="py-2.5 first:pt-0 last:pb-0">
                <Link href={`/events/${e.id}`} className="group flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <Badge>{soortKort(e.type)}</Badge>
                    <span className="truncate font-medium text-white group-hover:text-goud-licht">{e.title}</span>
                  </span>
                  <span className="text-sm text-tekst-2">{toonTijd(e.starts_at, "kort")} t/m {toonTijd(e.ends_at, "kort")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Kaart>
      )}

      {tab === "planning" && (
        <Kaart>
          <Zoekbalk placeholder="Zoek op titel, boss of skill" waarden={waarden} aantal={gefilterd.length}
            totaal={events.length} eenheid="events" filters={[
              { naam: "type", label: "Soort", opties: SOORT_OPTIES },
              { naam: "status", label: "Status", opties: Object.entries(STATUS_LABELS).map(([k, v]) => ({ waarde: k, label: v })) },
            ]} />
          <Tabel koppen={["Event", "Doel", "Periode", "Status", "In Discord", ""]} leeg={!gefilterd.length}
            leegTekst="Geen events gevonden. Pas je zoekopdracht aan of maak een nieuw event.">
            {gefilterd.map((e) => (
              <tr key={e.id}>
                <td><span className="flex items-center gap-2"><Badge>{soortKort(e.type)}</Badge>
                  <Link href={`/events/${e.id}`} className="font-medium text-white underline">{e.title}</Link></span></td>
                <td>{doelVan(e)}</td>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(e.starts_at, "kort")}<div className="text-hulp text-tekst-3">t/m {toonTijd(e.ends_at, "kort")}</div></td>
                <td><Badge soort={STATUS_KLEUR[statusNu(e)]}>{STATUS_LABELS[statusNu(e)] ?? e.status}</Badge></td>
                <td>{e.announce_message_id ? <Badge soort="goed">aangekondigd</Badge> : <Badge>nog niet</Badge>}</td>
                <td className="text-right">
                  {["gepland", "actief", "uitslag"].includes(statusNu(e)) && (
                    <ActieFormulier actie={annuleerEvent}>
                      <input type="hidden" name="id" value={e.id} />
                      <Knop variant="gevaar" klein bevestig={{
                        vraag: `${e.title} annuleren?`,
                        uitleg: "De bot haalt de aankondiging en het agenda-item binnen een minuut uit Discord. Dit kun je niet terugdraaien.",
                        ja: "Event annuleren", nee: "Laten staan",
                      }}>Annuleren</Knop>
                    </ActieFormulier>
                  )}
                </td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      )}

      {p.drop && (
        <ZijPaneel titel="Nieuw drop-event" sluitHref={hier}>
          <DropEventFormulier templates={templates} gekozen={gekozenTemplate} basisHref={dropHref} />
        </ZijPaneel>
      )}

      {p.nieuw && (
        <ZijPaneel titel="Nieuw event" sluitHref={hier}>
          <EventFormulier voorstel={{ type: p.soort, metric: p.metric, titel: p.titel, start: p.start }}
            standaardPrijzen={prijzenUit(inst.event_prijzen ?? ["10M gp", "5M gp", "2M gp"])}
            dropHref={dropHref} bingoHref="/bingo#nieuwe-bingo" />
        </ZijPaneel>
      )}
    </>
  );
}
