import type { Metadata } from "next";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BerichtOpsteller } from "@/components/BerichtOpsteller";
import { Emoji } from "@/components/DiscordTekst";
import { TemplateEditor } from "@/components/TemplateEditor";
import { Badge, Kaart, PaginaKop, Tabel } from "@/components/ui";
import { telStemmen, verwijderTemplate } from "@/lib/acties-berichten";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { uitslag, type VerzondenBericht } from "@/lib/domein/templates";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Berichten & polls" };

function Stemmen({ bericht }: { bericht: VerzondenBericht }) {
  const u = uitslag(bericht);
  if (!u) return <span className="text-tekst-3">nog niet geteld</span>;
  const top = [...u.rijen].sort((a, b) => b.stemmen - a.stemmen).slice(0, 3);
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {top.map((r) => (
        <span key={r.emoji} className={`inline-flex items-center gap-1 ${r.stemmen === u.max && u.max > 0 ? "font-semibold text-white" : "text-tekst"}`}>
          <Emoji tekst={r.emoji} /> {r.stemmen}
        </span>
      ))}
      <span className="text-hulp text-tekst-3">{u.totaal} totaal</span>
    </span>
  );
}

export default async function BerichtenPagina({ searchParams }: { searchParams: Promise<{ template?: string; nieuw?: string }> }) {
  await vereisBeheerder();
  const { template: gekozenId, nieuw } = await searchParams;
  const [templates, verzonden] = await Promise.all([data.templates(), data.verzondenBerichten()]);
  const gekozen = nieuw ? undefined : templates.find((t) => t.id === gekozenId) ?? templates[0];

  return (
    <>
      <PaginaKop titel="Berichten & polls"
        uitleg="Kies een template, vul de velden in en laat de bot het bericht plaatsen. Bij een stempoll zet de bot zelf alvast één reactie per optie eronder; leden hoeven alleen te klikken. In Discord kan staff ook /poll gebruiken." />

      <div className="grid gap-6 xl:grid-cols-[16rem_1fr]">
        <Kaart titel="Templates" className="xl:self-start">
          <ul className="flex flex-col gap-1">
            {templates.map((t) => (
              <li key={t.id}>
                <Link href={`/berichten?template=${t.id}`} aria-current={t.id === gekozen?.id ? "page" : undefined}
                  className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${t.id === gekozen?.id ? "bg-goud/15 text-goud-licht" : "text-tekst hover:bg-white/5"}`}>
                  <span className="truncate">{t.naam}</span>
                  {t.soort === "poll" && <Badge soort="goud">poll</Badge>}
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/berichten?nieuw=1" className="mt-3 block rounded-lg border border-dashed border-paneel-rand px-3 py-2 text-center text-sm text-tekst hover:border-goud hover:text-white">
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
                  <summary className="cursor-pointer text-sm text-tekst-2 hover:text-white">Tekst, soort en reacties aanpassen</summary>
                  <div className="mt-4"><TemplateEditor key={gekozen.id} template={gekozen} /></div>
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
            <Kaart titel="Nieuw template"><TemplateEditor /></Kaart>
          )}
        </div>
      </div>

      <Kaart titel="Geplaatste berichten" className="mt-6">
        <Tabel koppen={["Wanneer", "Bericht", "Kanaal", "Status", "Stemmen", ""]} leeg={!verzonden.length}
          leegTekst="Nog niets geplaatst. Kies hierboven een template of schrijf een bericht of poll.">
          {verzonden.map((b) => (
            <tr key={b.id}>
              <td className="whitespace-nowrap text-tekst-2">{toonTijd(b.created_at, "kort")}</td>
              <td className="font-medium">{b.titel}{b.door && <div className="text-xs font-normal text-tekst-3">door {b.door}</div>}</td>
              <td className="whitespace-nowrap text-tekst-2">{b.kanaal === "discord" ? "via /poll" : `#${b.kanaal}`}</td>
              <td>{b.message_id ? <Badge soort="goed">geplaatst</Badge> : <Badge soort="waarschuwing">wacht op bot</Badge>}</td>
              <td>{b.reacties.length ? <Stemmen bericht={b} /> : <span className="text-tekst-3">—</span>}</td>
              <td className="text-right">
                {b.message_id && b.reacties.length > 0 && (
                  <ActieFormulier actie={telStemmen}>
                    <input type="hidden" name="id" value={b.id} />
                    <Knop variant="secundair" klein>Stemmen tellen</Knop>
                  </ActieFormulier>
                )}
              </td>
            </tr>
          ))}
        </Tabel>
      </Kaart>
    </>
  );
}
