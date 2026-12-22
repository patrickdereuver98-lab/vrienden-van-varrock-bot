import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Agenda, EventRegel, type AgendaItem } from "@/components/Agenda";
import { Kaart, LegeStaat, Melding, PaginaKop } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { openConcept } from "@/lib/domein/ai";
import { AGENDA_DAGEN, maandagVan } from "@/lib/domein/agenda";
import { winnaarTekst } from "@/lib/domein/bingo";
import { doelVan, eenheid, liveStandUit, statusNu } from "@/lib/domein/events";
import { uitslag } from "@/lib/domein/templates";
import { plusDagen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Events" };

const FILTERS = [
  ["", "Alles"], ["BOTW", "BOTW"], ["SOTW", "SOTW"], ["DROP", "Drop"], ["BINGO", "Bingo"], ["LOS", "Los"], ["STEM", "Stemming"],
] as const;
const AFGELOPEN_ZICHTBAAR = 8;
/** Oude links met ?type=, ?tab=planning, ?nieuw=1 of ?drop=1 blijven werken. */
type Zoek = {
  q?: string; type?: string; soort?: string; week?: string; alles?: string; nieuw?: string; metric?: string; titel?: string;
  start?: string; drop?: string; template?: string;
};

type Regel = {
  sleutel: string; soort: string; titel: string; href: string; wanneer: string; stand?: string; zoek: string;
  groep: "wacht" | "loopt" | "klaar"; knop: string; primair?: boolean; van: string; tot: string; inAgenda: boolean;
  volgorde: number;
};

export default async function EventsPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  // Oude links openden een paneel op deze pagina.
  if (p.nieuw || p.drop) {
    const q = new URLSearchParams(Object.entries({
      soort: p.drop ? "DROP" : p.soort, metric: p.metric, titel: p.titel, start: p.start, template: p.template,
    }).filter((paar): paar is [string, string] => !!paar[1]));
    redirect(`/events/nieuw${q.size ? `?${q}` : ""}`);
  }
  const [events, inst, bingos, lopend, dropTwijfel, bingoTwijfel, winnaars, berichten] = await Promise.all([
    data.events(100), data.instellingen(), data.bingos().catch(() => []), data.lopendeBingo().catch(() => null),
    data.dropTwijfelPerEvent(), data.bingoTwijfelPerBingo(),
    data.winnaars().catch(() => []), data.verzondenBerichten(100).catch(() => []),
  ]);
  const concepten = await data.aiConcepten(events.filter((e) => e.type !== "DROP").map((e) => e.id));
  const vandaag = vandaagLokaal();
  const dag = (iso: string) => vandaagLokaal(new Date(iso));
  const dropOpen = new Map(dropTwijfel.map((d) => [d.id, d.aantal]));
  const nakijkTekst = (n: number) => `${n} screenshot${n === 1 ? "" : "s"} na te kijken`;

  const regels: Regel[] = [];
  for (const e of events) {
    const status = statusNu(e);
    const weg = status === "geannuleerd";
    const open = dropOpen.get(e.id) ?? 0;
    const eerste = liveStandUit(e.live_stand)?.regels[0];
    const winnaar = winnaars.find((w) => w.event_id === e.id && w.positie === 1);
    const prijzenOpen = winnaars.filter((w) => w.event_id === e.id && w.prijs && !w.prijs_uitgekeerd).length;
    const klaar = status === "afgelopen" || weg;
    const concept = openConcept(concepten, e.id)?.status === "klaar";
    regels.push({
      sleutel: e.id, soort: e.type, titel: e.title, href: concept ? `/events/${e.id}?tab=berichten` : `/events/${e.id}`, zoek: `${e.title} ${e.metric} ${doelVan(e)}`,
      groep: open || concept || (klaar && prijzenOpen) ? "wacht" : klaar ? "klaar" : "loopt",
      wanneer: status === "gepland" ? `start ${toonTijd(e.starts_at, "kort")}`
        : klaar ? `${toonTijd(e.starts_at, "datum")} t/m ${toonTijd(e.ends_at, "datum")}` : `tot ${toonTijd(e.ends_at, "kort")}`,
      stand: open ? nakijkTekst(open)
        : weg ? "geannuleerd"
          : status === "annuleren" ? "wordt geannuleerd"
            : concept ? "AI-bericht wacht op je"
        : klaar ? prijzenOpen ? `${prijzenOpen} ${prijzenOpen === 1 ? "prijs" : "prijzen"} nog uitkeren`
          : winnaar ? `${winnaar.rsn} won` : undefined
          : status === "uitslag" ? "wacht op de uitslag"
            : status === "gepland" ? (e.announce_message_id ? "aangekondigd" : "nog niet aangekondigd")
              : eerste && e.type !== "DROP" ? `${eerste.rsn} eerste met ${eerste.gained.toLocaleString("nl-NL")} ${eenheid(e.type, e.metric)}` : "loopt",
      knop: open ? "Nakijken" : klaar && prijzenOpen ? "Uitkeren" : "Openen", van: dag(e.starts_at), tot: dag(e.ends_at), inAgenda: !weg && status !== "annuleren",
      volgorde: Date.parse(klaar ? e.ends_at : status === "gepland" ? e.starts_at : e.ends_at),
    });
  }
  for (const b of bingos) {
    const open = bingoTwijfel.get(b.id) ?? 0;
    const klaar = b.status === "afgelopen";
    const begin = b.gestart_op ?? b.start_op ?? b.created_at;
    const prijzenOpen = winnaars.filter((w) => w.event_id === `bingo:${b.id}` && w.prijs && !w.prijs_uitgekeerd).length;
    regels.push({
      sleutel: b.id, soort: "BINGO", titel: b.titel, href: `/bingo/${b.id}`, zoek: b.titel,
      groep: open || (klaar && prijzenOpen) ? "wacht" : klaar ? "klaar" : "loopt",
      wanneer: b.status === "concept" ? (b.start_op ? `start gepland ${toonTijd(b.start_op, "kort")}` : "nog niet gestart")
        : klaar ? `${toonTijd(begin, "datum")} t/m ${toonTijd(b.geeindigd_op ?? b.created_at, "datum")}`
          : b.eind_op ? `tot ${toonTijd(b.eind_op, "kort")}` : `sinds ${toonTijd(begin, "kort")}`,
      stand: open ? nakijkTekst(open)
        : klaar ? prijzenOpen ? `${prijzenOpen} ${prijzenOpen === 1 ? "prijs" : "prijzen"} nog uitkeren` : winnaarTekst(b.uitslag)
          : b.status === "concept" ? "in de opzet"
            : lopend?.id === b.id && lopend.koploper ? `${lopend.koploper} staat voor, ${lopend.vakjes} van ${lopend.totaal} vakjes` : "loopt",
      knop: open ? "Nakijken" : klaar && prijzenOpen ? "Uitkeren" : b.status === "concept" ? "Verder opzetten" : "Openen",
      // Zonder einddatum loopt een bingo door tot iemand hem stopt.
      van: dag(begin), tot: klaar ? dag(b.geeindigd_op ?? b.created_at) : b.eind_op ? dag(b.eind_op) : b.status === "concept" ? dag(begin) : vandaag,
      inAgenda: b.status !== "concept" || !!b.start_op,
      volgorde: Date.parse(klaar ? b.geeindigd_op ?? b.created_at : begin),
    });
  }
  const stemGrens = plusDagen(vandaag, -14);
  for (const b of berichten) {
    if (!b.opties?.length) continue;
    const klaar = !!b.uitslag_op || !!b.afgesloten_op || dag(b.created_at) < stemGrens;
    const u = uitslag(b);
    regels.push({
      sleutel: b.id, soort: "STEM", titel: b.titel, href: "/events/stemmen", zoek: b.titel,
      groep: klaar ? "klaar" : "loopt", wanneer: `geplaatst ${toonTijd(b.created_at, "kort")}`,
      stand: b.afgesloten_op && !b.uitslag_op ? "afgesloten" : !b.message_id ? "wacht op de bot" : u ? `${u.totaal} ${u.totaal === 1 ? "stem" : "stemmen"} geteld` : "nog niet geteld",
      knop: "Openen", van: dag(b.created_at), tot: klaar ? dag(b.uitslag_op ?? b.afgesloten_op ?? b.created_at) : vandaag, inAgenda: !klaar,
      volgorde: Date.parse(b.created_at),
    });
  }

  const gekozen = p.soort ?? p.type?.toUpperCase() ?? "";
  const soort = FILTERS.some(([s]) => s === gekozen) ? gekozen : "";
  const zoek = parseZoek(p.q, []).tekst;
  const zichtbaar = regels.filter((r) => (!soort || r.soort === soort) && bevatAlles(zoek, [r.zoek]));
  const week = Math.max(-52, Math.min(52, Math.trunc(Number(p.week) || 0)));
  const start = plusDagen(maandagVan(vandaag), week * 7);

  const link = (extra: Record<string, string | undefined>) => {
    const uit = Object.entries({ soort: soort || undefined, q: p.q, week: week ? String(week) : undefined, ...extra })
      .filter((paar): paar is [string, string] => !!paar[1]);
    return uit.length ? `/events?${new URLSearchParams(uit)}` : "/events";
  };
  const agenda: AgendaItem[] = zichtbaar.filter((r) => r.inAgenda)
    .map(({ sleutel, soort, titel, href, van, tot }) => ({ sleutel, soort, titel, href, van, tot }));
  const groep = (g: Regel["groep"]) => zichtbaar.filter((r) => r.groep === g)
    .sort((a, b) => (g === "klaar" ? b.volgorde - a.volgorde : a.volgorde - b.volgorde));
  const klaar = groep("klaar");
  const groepen = [
    { titel: "Wacht op jou", lijst: groep("wacht") },
    { titel: "Loopt en gepland", lijst: groep("loopt") },
    { titel: "Afgelopen", lijst: p.alles ? klaar : klaar.slice(0, AFGELOPEN_ZICHTBAAR) },
  ].filter((g) => g.lijst.length);

  return (
    <>
      <PaginaKop titel="Events" uitleg="Alle soorten bij elkaar: losse events, BOTW, SOTW, drop-events (zoals Barrows), bingo en stemmingen. De bot kondigt een nieuw event binnen een minuut aan; een drop-event start op de starttijd." />
      {inst.feature_events === false && (
        <Melding soort="waarschuwing">
          Eventmeldingen staan uit bij <Link href="/events/instellingen" className="underline">Eventinstellingen</Link>. Nieuwe events worden pas aangekondigd als je ze weer aanzet.
        </Melding>
      )}

      <Agenda items={agenda} start={start} vandaag={vandaag}
        eerder={link({ week: String(week - AGENDA_DAGEN / 7 + 2) })} later={link({ week: String(week + 1) })} />

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <nav aria-label="Soort event" className="flex flex-wrap gap-2">
          {FILTERS.map(([s, label]) => (
            <Link key={s} href={link({ soort: s || undefined })} scroll={false} aria-current={soort === s ? "true" : undefined}
              className={`flex min-h-10 items-center rounded-full px-4 text-sm font-semibold shadow-vlak ${
                soort === s ? "bg-tekst text-white" : "bg-paneel text-tekst hover:text-merk"}`}>{label}</Link>
          ))}
        </nav>
        <form action="/events" role="search" className="w-full sm:ml-auto sm:w-64">
          {soort && <input type="hidden" name="soort" value={soort} />}
          <input name="q" type="search" defaultValue={p.q} placeholder="Zoek event" aria-label="Zoek event" className="veld" />
        </form>
      </div>

      {groepen.length ? groepen.map((g) => (
        <Kaart key={g.titel} titel={g.titel} lijst className="mt-6"
          actie={g.titel === "Afgelopen" && !p.alles && klaar.length > AFGELOPEN_ZICHTBAAR
            ? <Link href={link({ alles: "1" })} scroll={false} className="text-sm text-merk hover:underline">Alle {klaar.length} tonen</Link>
            : undefined}>
          <ul className="divide-y divide-paneel-rand">
            {g.lijst.map((r, i) => (
              <EventRegel key={r.sleutel} soort={r.soort} titel={r.titel} href={r.href} knopHref={r.knop === "Nakijken" ? `/nakijken?van=${r.sleutel}` : r.knop === "Uitkeren" ? "/winnaars?tab=prijzen" : r.href} wanneer={r.wanneer} stand={r.stand}
                knop={r.knop} primair={g.titel === "Wacht op jou" && i === 0} />
            ))}
          </ul>
        </Kaart>
      )) : (
        <div className="mt-6">
          <LegeStaat>{p.q || soort ? "Geen events gevonden. Pas je zoekopdracht aan." : <>Er zijn nog geen events. Maak er een met <Link href="/events/nieuw" className="font-semibold underline">Nieuw event</Link>.</>}</LegeStaat>
        </div>
      )}

    </>
  );
}
