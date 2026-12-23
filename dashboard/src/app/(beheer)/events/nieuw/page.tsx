import type { Metadata } from "next";

import { NieuwEvent } from "@/components/NieuwEvent";
import { Melding, PaginaKop } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { prijzenUit } from "@/lib/domein/events";

export const metadata: Metadata = { title: "Nieuw event" };

type Zoek = { soort?: string; metric?: string; titel?: string; start?: string; template?: string; item?: string; van?: string };

export default async function NieuwEventPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const [events, inst, templates, serverEmojis, stemOpties, rollen] = await Promise.all([
    data.events(100), data.instellingen(), data.eventTemplates().catch(() => []), data.serverEmojis(), data.stemOpties().catch(() => []), data.serverRollen(),
  ]);
  // "Nog een keer": alles van het oude event, behalve de datum en de tekst (die schrijf je opnieuw).
  const oud = p.van ? events.find((e) => e.id === p.van) : undefined;
  const voorstel = oud ? {
    type: oud.type, metric: oud.metric, titel: oud.title, locatie: oud.locatie ?? "", meedoen: oud.type === "LOS" ? !!oud.meedoen : undefined, doel: oud.doel ? String(oud.doel) : "",
    winnaars: oud.doel_winnaars ? String(oud.doel_winnaars) : "", prijzen: prijzenUit(oud.prijzen),
  } : { type: p.soort?.toUpperCase(), metric: p.metric, titel: p.titel, start: p.start, item: p.item?.slice(0, 80) };
  // Een drop-event begint leeg; een template vult pas iets in als je hem zelf aanklikt.
  const gekozen = templates.find((t) => t.id === p.template) ?? null;

  return (
    <>
      <PaginaKop titel="Nieuw event" terug={{ href: "/events", label: "Alle events" }} />
      {inst.feature_events === false && (
        <Melding soort="waarschuwing">Eventmeldingen staan uit. Een nieuw event wordt pas aangekondigd als je ze weer aanzet.</Melding>
      )}
      <NieuwEvent rollen={rollen} key={p.van ?? ""} voorstel={voorstel}
        anderen={events.filter((e) => e.status !== "geannuleerd" && e.status !== "annuleren")
          .map((e) => ({ titel: e.title, metric: e.metric, start: e.starts_at, eind: e.ends_at }))}
        templates={templates} template={gekozen} stemOpties={stemOpties} serverEmojis={serverEmojis} bingoKanaal={!!inst.channel_bingo}
        dropKanaal={String((inst.test_mode !== false ? inst.channel_test : inst.channel_events) ?? "")} />
    </>
  );
}
