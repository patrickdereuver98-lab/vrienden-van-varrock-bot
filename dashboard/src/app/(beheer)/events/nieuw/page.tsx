import type { Metadata } from "next";

import { DropEventFormulier } from "@/components/DropEventFormulier";
import { EventFormulier } from "@/components/EventFormulier";
import { SoortKeuze, Stap } from "@/components/SoortKeuze";
import { Kaart, Melding, PaginaKop } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { prijzenUit } from "@/lib/domein/events";

export const metadata: Metadata = { title: "Nieuw event" };

type Zoek = { soort?: string; metric?: string; titel?: string; start?: string; template?: string };

export default async function NieuwEventPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const soort = p.soort?.toUpperCase();
  const drop = soort === "DROP";
  const [events, inst, templates, serverEmojis] = await Promise.all([
    data.events(100), data.instellingen(), drop ? data.eventTemplates() : Promise.resolve([]), data.serverEmojis(),
  ]);
  const gekozen = p.template === "leeg" ? null : templates.find((t) => t.id === p.template) ?? templates[0] ?? null;

  return (
    <>
      <PaginaKop titel="Nieuw event" terug={{ href: "/events", label: "Alle events" }} />
      {inst.feature_events === false && (
        <Melding soort="waarschuwing">Eventmeldingen staan uit. Een nieuw event wordt pas aangekondigd als je ze weer aanzet.</Melding>
      )}
      {drop ? (
        <>
          <Stap nummer={1} titel="Wat voor event?"><SoortKeuze gekozen="DROP" /></Stap>
          <Stap nummer={2} titel="Drop-event instellen">
            <Kaart className="max-w-3xl">
              <DropEventFormulier serverEmojis={serverEmojis} templates={templates} gekozen={gekozen} basisHref="/events/nieuw?soort=DROP" />
            </Kaart>
          </Stap>
        </>
      ) : (
        <EventFormulier
          voorstel={{ type: soort, metric: p.metric, titel: p.titel, start: p.start }}
          standaardPrijzen={prijzenUit(inst.event_prijzen ?? ["10M gp", "5M gp", "2M gp"])}
          anderen={events.filter((e) => e.status !== "geannuleerd" && e.status !== "annuleren")
            .map((e) => ({ titel: e.title, metric: e.metric, start: e.starts_at, eind: e.ends_at }))} />
      )}
    </>
  );
}
