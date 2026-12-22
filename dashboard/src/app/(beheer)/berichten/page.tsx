import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BerichtOpsteller } from "@/components/BerichtOpsteller";
import { StemKnoppen, Stemmen, Winnaar } from "@/components/StemUitslag";
import { TemplateEditor } from "@/components/TemplateEditor";
import { Badge, Kaart, kiesTab, PaginaKop, Tabel, type Tab } from "@/components/ui";
import { Zoekbalk } from "@/components/Zoekbalk";
import { verwijderTemplate } from "@/lib/acties-berichten";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { toonTijd } from "@/lib/domein/tijd";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Berichten & polls" };

const TABS: Tab[] = [
  { sleutel: "templates", label: "Templates" },
  { sleutel: "geplaatst", label: "Geplaatst" },
];

type Params = { template?: string; nieuw?: string; tab?: string; q?: string; soort?: string; status?: string };

export default async function BerichtenPagina({ searchParams }: { searchParams: Promise<Params> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const { template: gekozenId, nieuw, tab: tabParam } = p;
  if (tabParam === "stemevent") redirect("/events/stemmen"); // verhuisd naar Events
  const tab = kiesTab(TABS, tabParam);
  const [templates, verzonden, serverEmojis] = await Promise.all([
    data.templates(), data.verzondenBerichten(200), data.serverEmojis(),
  ]);
  const wachtend = verzonden.filter((b) => !b.message_id).length;
  const zoekGeplaatst = parseZoek(p.q, []);
  const geplaatst = verzonden.filter((b) => bevatAlles(zoekGeplaatst.tekst, [b.titel, b.inhoud, b.door, b.kanaal])
    && (!p.soort || b.soort === p.soort)
    && (!p.status || (p.status === "wacht" ? !b.message_id : !!b.message_id)));
  const geplaatstWaarden = Object.fromEntries(Object.entries({ tab: "geplaatst", q: p.q, soort: p.soort, status: p.status })
    .filter(([, v]) => v)) as Record<string, string>;
  const gekozen = nieuw ? undefined : templates.find((t) => t.id === gekozenId) ?? templates[0];

  return (
    <>
      <PaginaKop titel="Berichten & polls"
        uitleg="Plaats een bericht of poll uit een template. Een stemevent voor het volgende event maak je bij Events > Stemmen.">
        {wachtend > 0 && (
          <Link href="/berichten?tab=geplaatst&status=wacht" className="rounded-full">
            <Badge soort="waarschuwing">{wachtend} {wachtend === 1 ? "wacht" : "wachten"} op plaatsen</Badge>
          </Link>
        )}
      </PaginaKop>

      {tab === "templates" && (
      <div className="grid gap-6 xl:grid-cols-[16rem_1fr]">
        <Kaart titel="Templates" className="xl:self-start">
          <ul className="flex flex-col gap-1">
            {templates.map((t) => (
              <li key={t.id}>
                <Link href={`/berichten?tab=templates&template=${t.id}`} aria-current={t.id === gekozen?.id ? "page" : undefined}
                  className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${t.id === gekozen?.id ? "bg-goud-zacht text-merk" : "text-tekst hover:bg-tekst/5"}`}>
                  <span className="truncate">{t.naam}</span>
                  {t.soort === "poll" && <Badge soort="goud">poll</Badge>}
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/berichten?tab=templates&nieuw=1" className="mt-3 block rounded-lg border border-dashed border-paneel-rand px-3 py-2 text-center text-sm text-tekst hover:border-merk hover:text-tekst">
            + Nieuw template
          </Link>
        </Kaart>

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
      </div>
      )}

      {tab === "geplaatst" && (
      <Kaart titel="Geplaatste berichten">
        <Zoekbalk placeholder="Zoek op titel, tekst of wie" waarden={geplaatstWaarden} aantal={geplaatst.length}
          totaal={verzonden.length} eenheid="berichten" filters={[
            { naam: "soort", label: "Soort", opties: [{ waarde: "poll", label: "Poll of stemevent" }, { waarde: "bericht", label: "Bericht" }] },
            { naam: "status", label: "Status", opties: [{ waarde: "geplaatst", label: "Geplaatst" }, { waarde: "wacht", label: "Wacht op bot" }] },
          ]} />
        <Tabel koppen={["Wanneer", "Bericht", "Kanaal", "Status", "Stemmen", ""]} leeg={!geplaatst.length}
          leegTekst={verzonden.length ? "Geen berichten gevonden. Pas je zoekopdracht aan." : "Nog niets geplaatst. Kies een template of stel een stemevent samen."}>
          {geplaatst.map((b) => (
            <tr key={b.id}>
              <td className="whitespace-nowrap text-tekst-2">{toonTijd(b.created_at, "kort")}</td>
              <td className="font-medium">{b.titel}{b.door && <div className="text-xs font-normal text-tekst-3">door {b.door}</div>}</td>
              <td className="whitespace-nowrap text-tekst-2">{b.kanaal === "discord" ? "via /poll" : `#${b.kanaal}`}</td>
              <td>{b.message_id ? <Badge soort="goed">geplaatst</Badge> : <Badge soort="waarschuwing">wacht op bot</Badge>}</td>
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
