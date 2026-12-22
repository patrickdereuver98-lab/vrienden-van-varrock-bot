import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { EventRegel } from "@/components/Agenda";
import { NieuwEventStart } from "@/components/NieuwEventStart";
import { Kaart, LegeStaat, Melding, PaginaKop } from "@/components/ui";
import { isEigenaar, vereisBeheerder } from "@/lib/auth";
import { eventRegels, type Regel } from "@/lib/event-regels";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Events" };

const FILTERS = [
  ["", "Alles"], ["BOTW", "BOTW"], ["SOTW", "SOTW"], ["DROP", "Drop"], ["BINGO", "Bingo"], ["LOS", "Los"], ["STEM", "Stemming"],
] as const;
const AFGELOPEN_ZICHTBAAR = 8;
/** Oude links met ?type=, ?tab=planning, ?nieuw=1 of ?drop=1 blijven werken. */
type Zoek = {
  q?: string; type?: string; soort?: string; alles?: string; nieuw?: string; metric?: string; titel?: string;
  start?: string; drop?: string; template?: string;
};

export default async function EventsPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const eigenaar = await isEigenaar();
  const p = await searchParams;
  // Oude links openden een paneel op deze pagina.
  if (p.nieuw || p.drop) {
    const q = new URLSearchParams(Object.entries({
      soort: p.drop ? "DROP" : p.soort, metric: p.metric, titel: p.titel, start: p.start, template: p.template,
    }).filter((paar): paar is [string, string] => !!paar[1]));
    redirect(`/events/nieuw${q.size ? `?${q}` : ""}`);
  }
  const { regels, inst } = await eventRegels();
  const gekozen = p.soort ?? p.type?.toUpperCase() ?? "";
  const soort = FILTERS.some(([s]) => s === gekozen) ? gekozen : "";
  const zoek = parseZoek(p.q, []).tekst;
  const zichtbaar = regels.filter((r) => (!soort || r.soort === soort) && bevatAlles(zoek, [r.zoek]));
  const link = (extra: Record<string, string | undefined>) => {
    const uit = Object.entries({ soort: soort || undefined, q: p.q, ...extra })
      .filter((paar): paar is [string, string] => !!paar[1]);
    return uit.length ? `/events?${new URLSearchParams(uit)}` : "/events";
  };
  const groep = (g: Regel["groep"]) => zichtbaar.filter((r) => r.groep === g)
    .sort((a, b) => (g === "klaar" ? b.volgorde - a.volgorde : a.volgorde - b.volgorde));
  const klaar = groep("klaar");
  const groepen = [
    { titel: "Wacht op jou", lijst: groep("wacht") },
    { titel: "Loopt en gepland", lijst: groep("loopt") },
    { titel: "Historie", lijst: p.alles ? klaar : klaar.slice(0, AFGELOPEN_ZICHTBAAR) },
  ].filter((g) => g.lijst.length);

  return (
    <>
      <PaginaKop titel="Events" uitleg="Alle soorten bij elkaar: losse events, BOTW, SOTW, drop-events (zoals Barrows), bingo en stemmingen. De bot kondigt een nieuw event binnen een minuut aan; een drop-event start op de starttijd." />
      {inst.feature_events === false && (
        <Melding soort="waarschuwing">
          Eventmeldingen staan uit bij <Link href="/events/instellingen" className="underline">Eventinstellingen</Link>. Nieuwe events worden pas aangekondigd als je ze weer aanzet.
        </Melding>
      )}

      <NieuwEventStart />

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
          actie={g.titel === "Historie" && !p.alles && klaar.length > AFGELOPEN_ZICHTBAAR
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
          <LegeStaat>{p.q || soort ? "Geen events gevonden. Pas je zoekopdracht aan." : "Er zijn nog geen events. Maak hierboven de eerste."}</LegeStaat>
        </div>
      )}
      {eigenaar && regels.length > 0 && (
        <p className="mt-6 text-right"><Link href="/events/opruimen" className="text-sm text-tekst-3 hover:text-merk hover:underline">Testevents opruimen</Link></p>
      )}
    </>
  );
}
