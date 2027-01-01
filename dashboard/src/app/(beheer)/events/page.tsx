import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { EventRegel } from "@/components/Agenda";
import { NieuwEventStart } from "@/components/NieuwEventStart";
import { RegelActie } from "@/components/RegelActie";
import { Kaart, LegeStaat, Melding, PaginaKop } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import { isEigenaar, vereisBeheerder } from "@/lib/auth";
import { eventRegels, type Regel } from "@/lib/event-regels";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Events" };

const AFGELOPEN_ZICHTBAAR = 8;
/** Oude links met ?type=, ?tab=planning, ?nieuw=1 of ?drop=1 blijven werken. */
type Zoek = {
  q?: string; soort?: string; alles?: string; historie?: string; nieuw?: string; metric?: string; titel?: string;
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
  const zoek = parseZoek(p.q, []).tekst;
  const link = (extra: Record<string, string | undefined>) => {
    const uit = Object.entries({ q: p.q, ...extra }).filter((paar): paar is [string, string] => !!paar[1]);
    return uit.length ? `/events?${new URLSearchParams(uit)}` : "/events";
  };
  const groep = (g: Regel["groep"]) => regels.filter((r) => r.groep === g && (g !== "klaar" || bevatAlles(zoek, [r.zoek])))
    .sort((a, b) => (g === "klaar" ? b.volgorde - a.volgorde : a.volgorde - b.volgorde));
  const klaar = groep("klaar");
  // Afgelopen events staan ingeklapt: je komt hier voor wat er nu loopt.
  const historieOpen = !!(p.historie || p.alles || p.q);
  const groepen = [
    { titel: "Wacht op jou", lijst: groep("wacht") },
    { titel: "Loopt en gepland", lijst: groep("loopt") },
    { titel: "Historie", lijst: !historieOpen ? [] : p.alles ? klaar : klaar.slice(0, AFGELOPEN_ZICHTBAAR) },
  ].filter((g) => g.lijst.length || (g.titel === "Historie" && (!!p.q || klaar.length > 0)));

  return (
    <>
      <PaginaKop titel="Events" uitleg="Alle soorten bij elkaar: losse events, BOTW, SOTW, drop-events (zoals Barrows), bingo en stemmingen. De bot kondigt een nieuw event binnen een minuut aan; een drop-event start op de starttijd." />
      {inst.feature_events === false && (
        <Melding soort="waarschuwing">
          Eventmeldingen staan uit bij <SnelLink href="/instellingen?tab=events" className="underline">Instellingen</SnelLink>. Nieuwe events worden pas aangekondigd als je ze weer aanzet.
        </Melding>
      )}

      <NieuwEventStart />

      {groepen.length ? groepen.map((g) => (
        <Kaart key={g.titel} titel={g.titel} lijst className="mt-6"
          actie={g.titel === "Historie" ? (
            <div className="flex items-center gap-3">
              {!historieOpen && (
                <SnelLink href={link({ historie: "1" })} scroll={false} className="whitespace-nowrap text-sm text-merk hover:underline">Tonen ({klaar.length})</SnelLink>
              )}
              {historieOpen && !p.alles && klaar.length > AFGELOPEN_ZICHTBAAR && (
                <SnelLink href={link({ alles: "1" })} scroll={false} className="whitespace-nowrap text-sm text-merk hover:underline">Alle {klaar.length} tonen</SnelLink>
              )}
              <form action="/events" role="search">
                <input name="q" type="search" defaultValue={p.q} placeholder="Zoek in historie" aria-label="Zoek in historie" className="veld w-44 sm:w-64" />
              </form>
            </div>
          ) : undefined}>
          {!g.lijst.length && historieOpen && <p className="p-5 text-sm text-tekst-3">Niets gevonden.</p>}
          <ul className="divide-y divide-paneel-rand">
            {g.lijst.map((r, i) => (
              <EventRegel key={r.sleutel} soort={r.soort} titel={r.titel} href={r.href} knopHref={r.knop === "Nakijken" ? `/nakijken?van=${r.sleutel}` : r.knop === "Uitkeren" ? "/winnaars?tab=prijzen" : r.href} wanneer={r.wanneer} stand={r.stand}
                knop={r.knop} primair={g.titel === "Wacht op jou" && i === 0}
                actie={g.titel === "Loopt en gepland" && r.weg ? <RegelActie soort={r.weg} id={r.sleutel} titel={r.titel} />
                  : g.titel === "Historie" && r.opnieuw ? (
                    <SnelLink href={r.opnieuw} className="knop-secundair whitespace-nowrap">Nog een keer<span className="sr-only">: {r.titel}</span></SnelLink>
                  ) : undefined} />
            ))}
          </ul>
        </Kaart>
      )) : (
        <div className="mt-6">
          <LegeStaat>Er zijn nog geen events. Maak hierboven de eerste.</LegeStaat>
        </div>
      )}
      {eigenaar && regels.length > 0 && (
        <p className="mt-6 text-right"><SnelLink href="/events/opruimen" className="text-sm text-tekst-3 hover:text-merk hover:underline">Testevents opruimen</SnelLink></p>
      )}
    </>
  );
}
