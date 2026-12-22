import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BerichtConcept } from "@/components/BerichtConcept";
import { BerichtMaker } from "@/components/BerichtMaker";
import { BerichtOpsteller } from "@/components/BerichtOpsteller";
import { StemKnoppen, Stemmen, Winnaar } from "@/components/StemUitslag";
import { TemplateEditor } from "@/components/TemplateEditor";
import { Badge, Kaart, LegeStaat, Melding, PaginaKop, Tabel } from "@/components/ui";
import { Zoekbalk } from "@/components/Zoekbalk";
import { verwijderTemplate } from "@/lib/acties-berichten";
import { verstuurOpnieuw } from "@/lib/acties-concept";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { conceptHangt } from "@/lib/domein/ai";
import { invoerVanEvent, LEGE_INVOER, onderwerpen } from "@/lib/domein/bericht";
import type { VerzondenBericht } from "@/lib/domein/templates";
import { toonTijd } from "@/lib/domein/tijd";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Berichten & polls" };

/** Na 2 minuten nog niet geplaatst: dan ging er waarschijnlijk iets mis (de actie kijkt of het nog in de wachtrij staat). */
function opnieuwKan(b: VerzondenBericht, nu = Date.now()): boolean {
  return !b.message_id && b.kanaal !== "discord" && nu - Date.parse(b.created_at) > 2 * 60_000;
}

type Params = { titel?: string; event?: string; stemmen?: string; template?: string; nieuw?: string; tab?: string; q?: string; soort?: string; status?: string };

export default async function BerichtenPagina({ searchParams }: { searchParams: Promise<Params> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const { template: gekozenId, nieuw, tab: tabParam } = p;
  if (tabParam === "stemevent") redirect("/events/stemmen"); // verhuisd naar Events
  // "templates" is de oude link naar een template; die staan nu links op Plaatsen.
  const geplaatstTab = tabParam === "geplaatst";
  const templateGevraagd = !!gekozenId || !!nieuw || tabParam === "templates";
  const maken = !geplaatstTab && !templateGevraagd;
  const [templates, verzonden, serverEmojis, concepten, stemOpties, events] = await Promise.all([
    data.templates(), data.verzondenBerichten(200), data.serverEmojis(), data.berichtConcepten(),
    maken ? data.stemOpties() : [], maken && p.event ? data.events(100) : [],
  ]);
  const wachtend = verzonden.filter((b) => !b.message_id).length;
  const keuzes = onderwerpen(stemOpties);
  const event = events.find((e) => e.id === p.event);
  const begin = { ...(event ? invoerVanEvent(event, keuzes) : LEGE_INVOER), stemmen: p.stemmen === "ja", ...(p.titel && !event ? { titel: p.titel.slice(0, 90) } : {}) };
  const openConcepten = concepten.filter((c) => c.status !== "geplaatst" && c.invoer);
  const netVerstuurd = concepten.filter((c) => c.status === "geplaatst").length;
  const zoekGeplaatst = parseZoek(p.q, []);
  const geplaatst = verzonden.filter((b) => bevatAlles(zoekGeplaatst.tekst, [b.titel, b.inhoud, b.door, b.kanaal])
    && (!p.soort || b.soort === p.soort)
    && (!p.status || (p.status === "wacht" ? !b.message_id : !!b.message_id)));
  const geplaatstWaarden = Object.fromEntries(Object.entries({ tab: "geplaatst", q: p.q, soort: p.soort, status: p.status })
    .filter(([, v]) => v)) as Record<string, string>;
  const gekozen = nieuw || maken ? undefined : templates.find((t) => t.id === gekozenId) ?? templates[0];
  const keuze = (actief: boolean) => `flex min-h-11 items-center justify-between gap-2 rounded-xl px-4 text-[0.9375rem] font-medium transition ${
    actief ? "bg-paneel text-tekst shadow-vlak" : "text-tekst-2 hover:text-tekst"}`;

  return (
    <>
      <PaginaKop titel="Berichten & polls"
        uitleg="Vul in wat je wilt. Gemini schrijft het in jullie stijl, jij past het aan en verstuurt het. Een stemevent voor het volgende event maak je bij Events > Stemmen.">
        {!maken && openConcepten.length > 0 && (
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
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8">
          <nav aria-label="Wat wil je plaatsen?" className="min-w-0">
            <Link href="/berichten" aria-current={maken ? "page" : undefined} className={keuze(maken)}>Schrijf met Gemini</Link>
            <h2 className="breed mb-1 mt-5 px-4 text-sm text-tekst-3">Templates</h2>
            <ul className="flex gap-1 overflow-x-auto [scrollbar-width:none] lg:flex-col">
              {templates.map((t) => (
                <li key={t.id} className="shrink-0">
                  <Link href={`/berichten?template=${t.id}`} aria-current={t.id === gekozen?.id ? "page" : undefined}
                    className={keuze(t.id === gekozen?.id)}>
                    <span className="truncate">{t.naam}</span>
                    {t.soort === "poll" && <Badge soort="goud">poll</Badge>}
                  </Link>
                </li>
              ))}
              <li className="shrink-0">
                <Link href="/berichten?nieuw=1" aria-current={nieuw ? "page" : undefined} className={keuze(!!nieuw)}>+ Nieuw template</Link>
              </li>
            </ul>
          </nav>

          {maken ? (
            <div className="grid min-w-0 items-start gap-6 xl:grid-cols-2">
              <Kaart titel="Wat wil je versturen?">
                {event && (
                  <Melding soort="info">Ingevuld vanuit {event.title}. De bot kondigt een BOTW of SOTW zelf al aan; dit wordt een extra bericht.</Melding>
                )}
                <div className={event ? "mt-4" : undefined}>
                  <BerichtMaker key={`${p.event ?? ""}-${p.stemmen ?? ""}`} begin={begin} catalogus={keuzes} serverEmojis={serverEmojis} />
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
          ) : (
            <div className="flex min-w-0 flex-col gap-6">
              {gekozen ? (
                <>
                  <Kaart titel={`Plaatsen: ${gekozen.naam}`}>
                    <BerichtOpsteller key={gekozen.id} template={gekozen} />
                  </Kaart>
                  <Kaart titel="Template bewerken">
                    <details>
                      <summary className="cursor-pointer text-sm text-tekst-2 hover:text-tekst">Tekst, soort en reacties aanpassen</summary>
                      <div className="mt-4"><TemplateEditor serverEmojis={serverEmojis} key={gekozen.id} template={gekozen} /></div>
                      <ActieFormulier actie={verwijderTemplate} className="mt-6 border-t border-paneel-rand pt-4">
                        <input type="hidden" name="id" value={gekozen.id} />
                        <Knop variant="gevaar" bevestig={{
                          vraag: `Template ${gekozen.naam} verwijderen?`,
                          uitleg: "Berichten die al in Discord staan, blijven staan. Het template zelf kun je niet terughalen.",
                          ja: "Template verwijderen", nee: "Bewaren",
                        }}>Template verwijderen</Knop>
                      </ActieFormulier>
                    </details>
                  </Kaart>
                </>
              ) : (
                <Kaart titel="Nieuw template"><TemplateEditor serverEmojis={serverEmojis} /></Kaart>
              )}
            </div>
          )}
        </div>
      )}

      {geplaatstTab && (
      <Kaart titel="Geplaatste berichten">
        <Zoekbalk placeholder="Zoek op titel, tekst of wie" waarden={geplaatstWaarden} aantal={geplaatst.length}
          totaal={verzonden.length} eenheid="berichten" filters={[
            { naam: "soort", label: "Soort", opties: [{ waarde: "poll", label: "Poll of stemevent" }, { waarde: "bericht", label: "Bericht" }] },
            { naam: "status", label: "Status", opties: [{ waarde: "geplaatst", label: "Geplaatst" }, { waarde: "wacht", label: "Wacht op bot" }] },
          ]} />
        <Tabel koppen={["Wanneer", "Bericht", "Kanaal", "Status", "Stemmen", ""]} leeg={!geplaatst.length}
          leegTekst={verzonden.length ? "Geen berichten gevonden. Pas je zoekopdracht aan." : "Nog niets geplaatst. Kies bij Plaatsen een template of laat Gemini schrijven."}>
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
