import type { Metadata } from "next";

import { EventFormulier } from "@/components/EventFormulier";
import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { annuleerEvent } from "@/lib/acties";
import { eventBerichtMetAi } from "@/lib/acties-eventbericht";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { STATUS_LABELS } from "@/lib/domein/events";
import { metricLabel } from "@/lib/domein/osrs";
import { toonTijd } from "@/lib/domein/tijd";
import { Zoekbalk } from "@/components/Zoekbalk";
import { bevatAlles, eenVan, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Events" };

const STATUS_KLEUR: Record<string, BadgeSoort> = {
  gepland: "neutraal", actief: "goed", afgelopen: "goud", annuleren: "waarschuwing", geannuleerd: "fout",
};

const SLEUTELS = ["type", "status", "doel"] as const;
const STATUS_ALIAS: Record<string, string> = { bezig: "actief", loopt: "actief", klaar: "afgelopen", open: "gepland" };
const VOORBEELDEN = [
  { filter: "type:botw", uitleg: "Alleen Boss of the Week" },
  { filter: "type:sotw", uitleg: "Alleen Skill of the Week" },
  { filter: "status:actief", uitleg: "Events die nu lopen" },
  { filter: "status:gepland", uitleg: "Nog niet begonnen" },
  { filter: "doel:zulrah", uitleg: "Op boss of skill" },
];

export default async function EventsPagina({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await vereisBeheerder();
  const { q = "" } = await searchParams;
  const [events, inst] = await Promise.all([data.events(100), data.instellingen()]);
  const open = events.filter((e) => e.status === "gepland" || e.status === "actief");
  const zoek = parseZoek(q, SLEUTELS);
  const gefilterd = events.filter((e) => bevatAlles(zoek.tekst, [e.title, e.metric, metricLabel(e.metric), e.type])
    && eenVan(zoek.filters.type, e.type)
    && eenVan(zoek.filters.status, e.status, STATUS_ALIAS)
    && (!zoek.filters.doel || zoek.filters.doel.every((d) => bevatAlles([d], [e.metric, metricLabel(e.metric)]))));

  return (
    <>
      <PaginaKop titel="Events" uitleg="Plan een Boss of the Week of Skill of the Week. De bot kondigt het binnen een minuut aan in #events en zet het in de Discord-agenda." />
      {inst.feature_events === false && (
        <p className="mb-4 text-sm text-amber-300">
          Let op: BOTW/SOTW-meldingen staan uit bij Bot-instellingen. Nieuwe events worden pas aangekondigd als je ze weer aanzet.
        </p>
      )}
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="grid content-start gap-6 xl:col-span-1">
          <Kaart titel="Nieuw event">
            <EventFormulier />
          </Kaart>
          {open.length > 0 && (
            <Kaart titel="Bericht met AI">
              <ActieFormulier actie={eventBerichtMetAi} className="grid gap-3">
                <p className="text-sm text-slate-400">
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
                <div><Knop>✨ Schrijf en plaats</Knop></div>
              </ActieFormulier>
            </Kaart>
          )}
        </div>
        <Kaart titel={q ? `${gefilterd.length} van ${events.length} events` : "Alle events"} className="xl:col-span-2">
          <Zoekbalk pad="/events" q={q} placeholder="Zoek op titel of boss, bv. zulrah status:actief"
            voorbeelden={VOORBEELDEN} />
          <Tabel koppen={["Event", "Doel", "Start", "Einde", "Status", "In Discord", ""]} leeg={!gefilterd.length}>
            {gefilterd.map((e) => (
              <tr key={e.id}>
                <td><span className="text-xs text-slate-400">[{e.type}]</span> <span className="font-medium">{e.title}</span></td>
                <td>{metricLabel(e.metric)}</td>
                <td className="whitespace-nowrap text-slate-400">{toonTijd(e.starts_at, "kort")}</td>
                <td className="whitespace-nowrap text-slate-400">{toonTijd(e.ends_at, "kort")}</td>
                <td><Badge soort={STATUS_KLEUR[e.status]}>{STATUS_LABELS[e.status] ?? e.status}</Badge></td>
                <td>{e.announce_message_id ? "✅" : "—"}</td>
                <td>
                  {(e.status === "gepland" || e.status === "actief") && (
                    <ActieFormulier actie={annuleerEvent}>
                      <input type="hidden" name="id" value={e.id} />
                      <Knop variant="secundair">Annuleren</Knop>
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
