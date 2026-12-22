import type { Metadata } from "next";

import { NieuwEvent } from "@/components/NieuwEvent";
import { Melding, PaginaKop } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { prijzenUit } from "@/lib/domein/events";

export const metadata: Metadata = { title: "Nieuw event" };

type Zoek = { soort?: string; metric?: string; titel?: string; start?: string; template?: string; item?: string };

export default async function NieuwEventPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const [events, inst, templates, serverEmojis, stemOpties] = await Promise.all([
    data.events(100), data.instellingen(), data.eventTemplates().catch(() => []), data.serverEmojis(), data.stemOpties().catch(() => []),
  ]);
  const gekozen = p.template === "leeg" ? null : templates.find((t) => t.id === p.template) ?? templates[0] ?? null;

  return (
    <>
      <PaginaKop titel="Nieuw event" terug={{ href: "/events", label: "Alle events" }} />
      {inst.feature_events === false && (
        <Melding soort="waarschuwing">Eventmeldingen staan uit. Een nieuw event wordt pas aangekondigd als je ze weer aanzet.</Melding>
      )}
      <NieuwEvent voorstel={{ type: p.soort?.toUpperCase(), metric: p.metric, titel: p.titel, start: p.start, item: p.item?.slice(0, 80) }}
        anderen={events.filter((e) => e.status !== "geannuleerd" && e.status !== "annuleren")
          .map((e) => ({ titel: e.title, metric: e.metric, start: e.starts_at, eind: e.ends_at }))}
        standaardPrijzen={prijzenUit(inst.event_prijzen ?? ["10M gp", "5M gp", "2M gp"])}
        templates={templates} template={gekozen} stemOpties={stemOpties} serverEmojis={serverEmojis} bingoKanaal={!!inst.channel_bingo}
        dropKanaal={String((inst.test_mode !== false ? inst.channel_test : inst.channel_events) ?? "")} />
    </>
  );
}
