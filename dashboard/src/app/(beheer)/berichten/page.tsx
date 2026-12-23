import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BerichtOpsteller } from "@/components/BerichtOpsteller";
import { StemKnoppen, Stemmen, Winnaar } from "@/components/StemUitslag";
import { Badge, Kaart, PaginaKop, Tabel } from "@/components/ui";
import { Zoekbalk } from "@/components/Zoekbalk";
import { SnelLink } from "@/components/SnelLink";
import { annuleerIngepland } from "@/lib/acties-berichten";
import { verstuurOpnieuw } from "@/lib/acties-concept";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { nogIngepland } from "@/lib/domein/inplannen";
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
  // Een extra bericht over een event staat bij het event zelf.
  if (p.event) redirect(`/events/${encodeURIComponent(p.event)}?tab=berichten`);
  const geplaatstTab = tabParam === "geplaatst";
  const [verzonden, serverEmojis, ingepland] = await Promise.all([
    data.verzondenBerichten(200), data.serverEmojis(), data.ingeplandeBerichten(),
  ]);
  // Stemberichten (met gekozen opties) staan in hun eigen lijst bij Events > Stemmen. Ingeplande berichten
  // staan bovenaan en wachten niet op de bot.
  const later = new Set(ingepland.map((i) => i.bericht.id));
  const berichten = verzonden.filter((b) => !b.opties?.length && !later.has(b.id));
  const wachtend = berichten.filter((b) => !b.message_id).length;
  const basis = { soort_event: "Bericht", titel: p.titel?.slice(0, 90) ?? "" };
  const zoekGeplaatst = parseZoek(p.q, []);
  const geplaatst = berichten.filter((b) => bevatAlles(zoekGeplaatst.tekst, [b.titel, b.inhoud, b.door, b.kanaal]));
  const geplaatstWaarden: Record<string, string> = { tab: "geplaatst", ...(p.q ? { q: p.q } : {}) };

  return (
    <>
      <PaginaKop titel="Berichten" uitleg="Kies een kanaal, typ je bericht of laat Gemini het uitschrijven, en verstuur.">
        {wachtend > 0 && (
          <SnelLink href="/berichten?tab=geplaatst" className="rounded-full">
            <Badge soort="waarschuwing">{wachtend} {wachtend === 1 ? "wacht" : "wachten"} op plaatsen</Badge>
          </SnelLink>
        )}
      </PaginaKop>

      {ingepland.length > 0 && (
        <Kaart titel="Ingepland" className="mb-6">
          <ul className="divide-y divide-paneel-rand/60">
            {ingepland.map(({ opdrachtId, vanaf, bericht: b }) => (
              <li key={opdrachtId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
                <div className="min-w-0 flex-1 basis-52">
                  <div className="font-semibold text-tekst">{toonTijd(vanaf, "kort")} <span className="font-normal text-tekst-3">in #{b.kanaal}{nogIngepland(vanaf) ? "" : " · te laat, wacht op de bot"}</span></div>
                  <p className="truncate text-sm text-tekst-2">{b.opties?.length ? b.titel : b.inhoud}</p>
                </div>
                <ActieFormulier actie={annuleerIngepland}>
                  <input type="hidden" name="id" value={opdrachtId} />
                  <Knop variant="secundair" klein bevestig={{
                    vraag: "Ingepland bericht annuleren?", uitleg: `Het wordt dan niet verstuurd op ${toonTijd(vanaf, "kort")}.`,
                    ja: "Annuleren", nee: "Laten staan",
                  }}>Annuleren</Knop>
                </ActieFormulier>
              </li>
            ))}
          </ul>
        </Kaart>
      )}

      {!geplaatstTab && (
        <Kaart titel="Nieuw bericht">
          <BerichtOpsteller basis={basis} serverEmojis={serverEmojis} inplanbaar />
        </Kaart>
      )}

      {geplaatstTab && (
      <Kaart titel="Geplaatste berichten">
        <p className="mb-3 text-sm text-tekst-2">Stemmingen staan bij <SnelLink href="/events/stemmen" className="font-semibold text-merk underline">Events &gt; Stemmen</SnelLink>.</p>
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
