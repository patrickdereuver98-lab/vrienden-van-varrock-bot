import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BerichtOpsteller } from "@/components/BerichtOpsteller";
import { StemKnoppen, Stemmen, Winnaar } from "@/components/StemUitslag";
import { Badge, Kaart, Melding, PaginaKop, Tabel } from "@/components/ui";
import { Zoekbalk } from "@/components/Zoekbalk";
import { verstuurOpnieuw } from "@/lib/acties-concept";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { invoerVanEvent, onderwerpen } from "@/lib/domein/bericht";
import { opnieuwKan } from "@/lib/domein/opnieuw";
import { toonTijd } from "@/lib/domein/tijd";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Berichten" };

type Params = { titel?: string; event?: string; stemmen?: string; tab?: string; q?: string };

export default async function BerichtenPagina({ searchParams }: { searchParams: Promise<Params> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const { tab: tabParam } = p;
  if (tabParam === "stemevent") redirect("/events/stemmen"); // verhuisd naar Events
  // Stemmingen maak je op één plek; oude links met ?stemmen=ja gaan daarheen.
  if (p.stemmen === "ja") redirect("/events/nieuw?soort=STEM");
  const geplaatstTab = tabParam === "geplaatst";
  const [verzonden, serverEmojis, events] = await Promise.all([
    data.verzondenBerichten(200), data.serverEmojis(), !geplaatstTab && p.event ? data.events(100) : [],
  ]);
  // Stemberichten (met gekozen opties) staan in hun eigen lijst bij Events > Stemmen.
  const berichten = verzonden.filter((b) => !b.opties?.length);
  const wachtend = berichten.filter((b) => !b.message_id).length;
  const event = events.find((e) => e.id === p.event);
  const van = event ? invoerVanEvent(event, onderwerpen([])) : null;
  const basis = van
    ? { soort_event: van.soort_event, titel: van.titel, onderwerp: van.opties[0]?.naam, wanneer: van.wanneer, einde: van.einde, prijzen: van.prijzen }
    : { soort_event: "Bericht", titel: p.titel?.slice(0, 90) ?? "" };
  const zoekGeplaatst = parseZoek(p.q, []);
  const geplaatst = berichten.filter((b) => bevatAlles(zoekGeplaatst.tekst, [b.titel, b.inhoud, b.door, b.kanaal]));
  const geplaatstWaarden: Record<string, string> = { tab: "geplaatst", ...(p.q ? { q: p.q } : {}) };

  return (
    <>
      <PaginaKop titel="Berichten" uitleg="Kies een kanaal, typ je bericht of laat Gemini het uitschrijven, en verstuur.">
        {wachtend > 0 && (
          <Link href="/berichten?tab=geplaatst" className="rounded-full">
            <Badge soort="waarschuwing">{wachtend} {wachtend === 1 ? "wacht" : "wachten"} op plaatsen</Badge>
          </Link>
        )}
      </PaginaKop>

      {!geplaatstTab && (
        <Kaart titel="Nieuw bericht">
          {event && (
            <Melding soort="info">Over {event.title}: Gemini kent de datum en prijzen al. De bot kondigt een BOTW of SOTW zelf al aan; dit wordt een extra bericht.</Melding>
          )}
          <div className={event ? "mt-4" : undefined}>
            <BerichtOpsteller key={p.event ?? ""} basis={basis} serverEmojis={serverEmojis} />
          </div>
        </Kaart>
      )}

      {geplaatstTab && (
      <Kaart titel="Geplaatste berichten">
        <p className="mb-3 text-sm text-tekst-2">Stemmingen staan bij <Link href="/events/stemmen" className="font-semibold text-merk underline">Events &gt; Stemmen</Link>.</p>
        <Zoekbalk placeholder="Zoek op titel, tekst of wie" waarden={geplaatstWaarden} aantal={geplaatst.length}
          totaal={berichten.length} eenheid="berichten" />
        <Tabel koppen={["Wanneer", "Bericht", "Kanaal", "Status", "Stemmen", ""]} leeg={!geplaatst.length}
          leegTekst={berichten.length ? "Geen berichten gevonden. Pas je zoekopdracht aan." : "Nog niets geplaatst."}>
          {geplaatst.map((b) => (
            <tr key={b.id}>
              <td className="whitespace-nowrap text-tekst-2">{toonTijd(b.created_at, "kort")}</td>
              <td className="font-medium">{b.titel}{b.door && <div className="text-xs font-normal text-tekst-3">door {b.door}</div>}</td>
              <td className="whitespace-nowrap text-tekst-2">{b.kanaal === "discord" ? "via /poll" : `#${b.kanaal}`}</td>
              <td>{b.message_id ? <Badge soort="goed">geplaatst</Badge> : <Badge soort="waarschuwing">wacht op bot</Badge>}
                {opnieuwKan(b) && (
                  <ActieFormulier actie={verstuurOpnieuw} className="mt-2">
                    <input type="hidden" name="id" value={b.id} />
                    <Knop variant="secundair" klein bevestig={{
                      vraag: `${b.titel} opnieuw versturen?`,
                      uitleg: "Kijk eerst in Discord of het bericht er niet al staat. Anders staat het er straks dubbel.",
                      ja: "Opnieuw versturen", nee: "Annuleren",
                    }}>Opnieuw versturen</Knop>
                  </ActieFormulier>
                )}
              </td>
              <td>
                {b.reacties.length ? <Stemmen bericht={b} /> : <span className="text-tekst-3">—</span>}
                <Winnaar bericht={b} />
              </td>
              <td className="text-right">
                <StemKnoppen bericht={b} />
              </td>
            </tr>
          ))}
        </Tabel>
      </Kaart>
      )}
    </>
  );
}
