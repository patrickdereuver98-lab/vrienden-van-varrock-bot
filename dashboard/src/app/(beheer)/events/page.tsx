import { Sparkles } from "lucide-react";
import type { Metadata } from "next";

import { ConceptKaart } from "@/components/ConceptKaart";
import { EventFormulier } from "@/components/EventFormulier";
import { LiveTop } from "@/components/LiveTop";
import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { annuleerEvent } from "@/lib/acties";
import { eventBerichtMetAi } from "@/lib/acties-eventbericht";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { STATUS_LABELS, liveStandUit, prijzenUit } from "@/lib/domein/events";
import { metricLabel } from "@/lib/domein/osrs";
import { toonTijd, utcNaarLokaalVeld } from "@/lib/domein/tijd";
import { Zoekbalk } from "@/components/Zoekbalk";
import { bevatAlles, eenVan, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Events" };

const STATUS_KLEUR: Record<string, BadgeSoort> = {
  gepland: "neutraal", actief: "goed", afgelopen: "goud", annuleren: "waarschuwing", geannuleerd: "fout",
};

const SLEUTELS = ["type", "status", "doel"] as const;
const STATUS_ALIAS: Record<string, string> = { bezig: "actief", loopt: "actief", klaar: "afgelopen", open: "gepland" };
type Zoek = { q?: string; type?: string; status?: string };

export default async function EventsPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const q = zoekUitParams(p, SLEUTELS);
  const waarden = Object.fromEntries(Object.entries(p).filter(([, v]) => v)) as Record<string, string>;
  const [events, inst, concepten] = await Promise.all([data.events(100), data.instellingen(), data.concepten()]);
  const open = events.filter((e) => e.status === "gepland" || e.status === "actief");
  const lopend = events.filter((e) => e.status === "actief").sort((a, b) => a.ends_at.localeCompare(b.ends_at));
  const zoek = parseZoek(q, SLEUTELS);
  const gefilterd = events.filter((e) => bevatAlles(zoek.tekst, [e.title, e.metric, metricLabel(e.metric), e.type])
    && eenVan(zoek.filters.type, e.type)
    && eenVan(zoek.filters.status, e.status, STATUS_ALIAS)
    && (!zoek.filters.doel || zoek.filters.doel.every((d) => bevatAlles([d], [e.metric, metricLabel(e.metric)]))));

  return (
    <>
      <PaginaKop titel="Events" uitleg="Plan een Boss of the Week of Skill of the Week. De bot kondigt het binnen een minuut aan in #events en zet het in de Discord-agenda." />
      {inst.feature_events === false && (
        <p className="mb-4 text-sm text-let-op">
          Let op: BOTW/SOTW-meldingen staan uit bij Bot-instellingen. Nieuwe events worden pas aangekondigd als je ze weer aanzet.
        </p>
      )}
      {lopend.length > 0 && (
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          {lopend.map((e) => {
            const prijzen = prijzenUit(e.prijzen);
            return (
              <Kaart key={e.id} titel={`[${e.type}] ${e.title}`}
                uitleg={`${metricLabel(e.metric)} · t/m ${toonTijd(e.ends_at, "kort")} · in Discord elk ${Number(inst.stand_interval_minuten ?? 60)} min bijgewerkt`}>
                <LiveTop type={e.type} stand={liveStandUit(e.live_stand)} bijgewerkt={e.stand_bijgewerkt_op} />
                {prijzen.length > 0 && (
                  <p className="mt-3 text-hulp text-tekst-3">Prijzen: {prijzen.map((p, i) => `${i + 1}. ${p}`).join(" · ")}</p>
                )}
              </Kaart>
            );
          })}
        </div>
      )}
      {(concepten.length > 0 || inst.feature_event_concepten !== false) && (
        <Kaart titel="Voorstellen van de bot" className="mb-6"
          uitleg="De bot stelt per soort de volgende week voor, met een skill of boss die een tijd niet aan de beurt was. Pas aan wat je wilt en keur goed; dan wordt het een gewoon event.">
          {concepten.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {concepten.map((c) => (
                <ConceptKaart key={c.id} c={{
                  id: c.id, type: c.type, metric: c.metric, title: c.title, reden: c.reden,
                  start: utcNaarLokaalVeld(c.starts_at), eind: utcNaarLokaalVeld(c.ends_at), prijzen: prijzenUit(c.prijzen),
                }} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-tekst-3">
              Nu geen voorstellen: er staat al genoeg gepland, of de bot maakt binnen een uur een nieuw voorstel.
            </p>
          )}
        </Kaart>
      )}
      <div className="grid gap-6 xl:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          <Kaart titel="Nieuw event">
            <EventFormulier />
          </Kaart>
          {open.length > 0 && (
            <Kaart titel="Bericht met AI">
              <ActieFormulier actie={eventBerichtMetAi} className="grid gap-3">
                <p className="text-sm text-tekst-2">
                  Gemini schrijft een extra aankondiging en de bot plaatst die in #events.
                </p>
                <div>
                  <label className="label" htmlFor="ai-event">Event</label>
                  <select id="ai-event" name="event_id" className="veld" defaultValue={open[0].id}>
                    {open.map((e) => <option key={e.id} value={e.id}>[{e.type}] {e.title}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="ai-wens">Wens (optioneel)</label>
                  <input id="ai-wens" name="wens" maxLength={300} className="veld"
                    placeholder="bv. grappig, noem dat het de laatste dag is" />
                </div>
                <div><Knop><Sparkles aria-hidden className="size-4" /> Schrijf en plaats</Knop></div>
              </ActieFormulier>
            </Kaart>
          )}
        </div>
        <Kaart titel="Alle events">
          <Zoekbalk placeholder="Zoek op titel, boss of skill" waarden={waarden} aantal={gefilterd.length}
            totaal={events.length} eenheid="events" filters={[
              { naam: "type", label: "Soort", opties: [{ waarde: "BOTW", label: "Boss of the Week" }, { waarde: "SOTW", label: "Skill of the Week" }] },
              { naam: "status", label: "Status", opties: Object.entries(STATUS_LABELS).map(([k, v]) => ({ waarde: k, label: v })) },
            ]} />
          <Tabel koppen={["Event", "Doel", "Periode", "Status", "In Discord", ""]} leeg={!gefilterd.length}>
            {gefilterd.map((e) => (
              <tr key={e.id}>
                <td><span className="text-hulp text-tekst-2">[{e.type}]</span> <span className="font-medium text-white">{e.title}</span></td>
                <td>{metricLabel(e.metric)}</td>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(e.starts_at, "kort")}<div className="text-hulp text-tekst-3">t/m {toonTijd(e.ends_at, "kort")}</div></td>
                <td><Badge soort={STATUS_KLEUR[e.status]}>{STATUS_LABELS[e.status] ?? e.status}</Badge></td>
                <td>{e.announce_message_id ? <Badge soort="goed">aangekondigd</Badge> : <Badge>nog niet</Badge>}</td>
                <td className="text-right">
                  {(e.status === "gepland" || e.status === "actief") && (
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
      </div>
    </>
  );
}
