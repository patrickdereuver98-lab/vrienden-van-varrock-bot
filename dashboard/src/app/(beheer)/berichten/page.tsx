import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BerichtConcept } from "@/components/BerichtConcept";
import { BerichtMaker } from "@/components/BerichtMaker";
import { StemKnoppen, Stemmen, Winnaar } from "@/components/StemUitslag";
import { Badge, Kaart, LegeStaat, Melding, PaginaKop, Tabel } from "@/components/ui";
import { Zoekbalk } from "@/components/Zoekbalk";
import { verstuurOpnieuw } from "@/lib/acties-concept";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { conceptHangt } from "@/lib/domein/ai";
import { invoerVanEvent, LEGE_INVOER, onderwerpen } from "@/lib/domein/bericht";
import { opnieuwKan } from "@/lib/domein/opnieuw";
import { toonTijd } from "@/lib/domein/tijd";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Berichten & polls" };

type Params = { titel?: string; event?: string; stemmen?: string; tab?: string; q?: string; soort?: string; status?: string };

export default async function BerichtenPagina({ searchParams }: { searchParams: Promise<Params> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const { tab: tabParam } = p;
  if (tabParam === "stemevent") redirect("/events/stemmen"); // verhuisd naar Events
  // Stemmingen maak je op één plek; oude links met ?stemmen=ja gaan daarheen.
  if (p.stemmen === "ja") redirect("/events/nieuw?soort=STEM");
  const geplaatstTab = tabParam === "geplaatst";
  const [verzonden, serverEmojis, concepten, stemOpties, events] = await Promise.all([
    data.verzondenBerichten(200), data.serverEmojis(), data.berichtConcepten(),
    !geplaatstTab ? data.stemOpties() : [], !geplaatstTab && p.event ? data.events(100) : [],
  ]);
  // Stemberichten (met gekozen opties) staan in hun eigen lijst bij Events > Stemmen.
  const berichten = verzonden.filter((b) => !b.opties?.length);
  const wachtend = berichten.filter((b) => !b.message_id).length;
  const keuzes = onderwerpen(stemOpties);
  const event = events.find((e) => e.id === p.event);
  const begin = { ...(event ? invoerVanEvent(event, keuzes) : LEGE_INVOER), stemmen: false, ...(p.titel && !event ? { titel: p.titel.slice(0, 90) } : {}) };
  const openConcepten = concepten.filter((c) => c.status !== "geplaatst" && c.invoer);
  const netVerstuurd = concepten.filter((c) => c.status === "geplaatst").length;
  const zoekGeplaatst = parseZoek(p.q, []);
  const geplaatst = berichten.filter((b) => bevatAlles(zoekGeplaatst.tekst, [b.titel, b.inhoud, b.door, b.kanaal])
    && (!p.soort || b.soort === p.soort)
    && (!p.status || (p.status === "wacht" ? !b.message_id : !!b.message_id)));
  const geplaatstWaarden = Object.fromEntries(Object.entries({ tab: "geplaatst", q: p.q, soort: p.soort, status: p.status })
    .filter(([, v]) => v)) as Record<string, string>;

  return (
    <>
      <PaginaKop titel="Berichten & polls"
        uitleg="Vul in wat je wilt. Gemini schrijft het in jullie stijl, jij past het aan en verstuurt het.">
        {geplaatstTab && openConcepten.length > 0 && (
          <Link href="/berichten" className="rounded-full">
            <Badge soort="info">{openConcepten.length} {openConcepten.length === 1 ? "concept" : "concepten"}</Badge>
          </Link>
        )}
        {wachtend > 0 && (
          <Link href="/berichten?tab=geplaatst&status=wacht" className="rounded-full">
            <Badge soort="waarschuwing">{wachtend} {wachtend === 1 ? "wacht" : "wachten"} op plaatsen</Badge>
          </Link>
        )}
      </PaginaKop>

      {!geplaatstTab && (
            <div className="grid min-w-0 items-start gap-6 xl:grid-cols-2">
              <Kaart titel="Wat wil je versturen?">
                {event && (
                  <Melding soort="info">Ingevuld vanuit {event.title}. De bot kondigt een BOTW of SOTW zelf al aan; dit wordt een extra bericht.</Melding>
                )}
                <div className={event ? "mt-4" : undefined}>
                  <BerichtMaker key={p.event ?? ""} begin={begin} catalogus={keuzes} serverEmojis={serverEmojis} />
                </div>
              </Kaart>
              <section aria-label="Concepten" className={`flex min-w-0 flex-col gap-4 ${openConcepten.length ? "max-xl:order-first" : ""}`}>
                <h2 className="breed text-lg leading-6 text-tekst">Concepten</h2>
                {netVerstuurd > 0 && (
                  <p role="status" className="text-sm text-goed">
                    {netVerstuurd === 1 ? "Je bericht is" : `${netVerstuurd} berichten zijn`} onderweg naar Discord.{" "}
                    <Link href="/berichten?tab=geplaatst" className="underline">Bekijk geplaatste berichten</Link>
                  </p>
                )}
                {openConcepten.map((c) => (
                  <BerichtConcept key={`${c.id}-${c.status}`} concept={c} invoer={c.invoer!} hangt={conceptHangt(c)} serverEmojis={serverEmojis} />
                ))}
                {!openConcepten.length && <LegeStaat>Nog geen concepten. Vul het formulier in en laat Gemini schrijven.</LegeStaat>}
              </section>
            </div>
      )}

      {geplaatstTab && (
      <Kaart titel="Geplaatste berichten">
        <p className="mb-3 text-sm text-tekst-2">Stemmingen staan bij <Link href="/events/stemmen" className="font-semibold text-merk underline">Events &gt; Stemmen</Link>.</p>
        <Zoekbalk placeholder="Zoek op titel, tekst of wie" waarden={geplaatstWaarden} aantal={geplaatst.length}
          totaal={berichten.length} eenheid="berichten" filters={[
            { naam: "soort", label: "Soort", opties: [{ waarde: "poll", label: "Poll" }, { waarde: "bericht", label: "Bericht" }] },
            { naam: "status", label: "Status", opties: [{ waarde: "geplaatst", label: "Geplaatst" }, { waarde: "wacht", label: "Wacht op bot" }] },
          ]} />
        <Tabel koppen={["Wanneer", "Bericht", "Kanaal", "Status", "Stemmen", ""]} leeg={!geplaatst.length}
          leegTekst={berichten.length ? "Geen berichten gevonden. Pas je zoekopdracht aan." : "Nog niets geplaatst. Laat Gemini bij Plaatsen iets schrijven."}>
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
