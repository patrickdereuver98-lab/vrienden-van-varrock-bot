import type { Metadata } from "next";

import { Agenda } from "@/components/Agenda";
import { PaginaKop } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import { AGENDA_DAGEN, maandagVan } from "@/lib/domein/agenda";
import { plusDagen } from "@/lib/domein/tijd";
import { eventRegels } from "@/lib/event-regels";

export const metadata: Metadata = { title: "Agenda" };

export default async function AgendaPagina({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const { regels, vandaag } = await eventRegels();
  const week = Math.max(-52, Math.min(52, Math.trunc(Number(p.week) || 0)));
  const items = regels.filter((r) => r.inAgenda).map(({ sleutel, soort, titel, href, van, tot }) => ({ sleutel, soort, titel, href, van, tot }));
  const link = (w: number) => (w ? `/events/agenda?week=${w}` : "/events/agenda");

  return (
    <>
      <PaginaKop titel="Agenda" uitleg="Wat er wanneer loopt, alle soorten events bij elkaar." />
      <Agenda items={items} start={plusDagen(maandagVan(vandaag), week * 7)} vandaag={vandaag}
        eerder={link(week - AGENDA_DAGEN / 7 + 2)} later={link(week + 1)} />
    </>
  );
}
