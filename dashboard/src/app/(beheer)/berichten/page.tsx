import type { Metadata } from "next";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BerichtOpsteller } from "@/components/BerichtOpsteller";
import { Emoji } from "@/components/DiscordTekst";
import { StemEventOpsteller } from "@/components/StemEventOpsteller";
import { TemplateEditor } from "@/components/TemplateEditor";
import { Badge, Kaart, kiesTab, PaginaKop, Tabbladen, Tabel, type Tab } from "@/components/ui";
import { Zoekbalk } from "@/components/Zoekbalk";
import { telStemmen, verwijderStemOptie, verwijderTemplate, zetUitslag } from "@/lib/acties-berichten";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { BOSSES, SKILLS } from "@/lib/domein/osrs";
import { eventSoort, groepeer } from "@/lib/domein/stemevent";
import { uitslag, type VerzondenBericht } from "@/lib/domein/templates";
import { toonTijd, utcNaarLokaalVeld } from "@/lib/domein/tijd";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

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

/** Winnaar van een geteld stemevent, met een link om hem als event te plannen als WOM hem bijhoudt. */
function Winnaar({ bericht }: { bericht: VerzondenBericht }) {
  const u = uitslag(bericht);
  if (!u || !u.max || !bericht.opties?.length) return null;
  const winnaars = bericht.opties.filter((o) => (bericht.stemmen?.[o.emoji] ?? 0) === u.max);
  const w = winnaars.length === 1 ? winnaars[0] : null;
  const soort = eventSoort(w?.metric, BOSSES, SKILLS);
  const plan = w && soort ? new URLSearchParams({
    tab: "planning", nieuw: "1", soort, metric: w.metric!, titel: w.naam,
    ...(bericht.event_start && new Date(bericht.event_start) > new Date() ? { start: utcNaarLokaalVeld(bericht.event_start) } : {}),
  }) : null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
      <span className="text-tekst-2">
        {w ? <>Winnaar: <Emoji tekst={w.emoji} /> {w.naam}</> : `Gelijkspel: ${winnaars.map((o) => o.naam).join(", ")}`}
      </span>
      {plan && <Link href={`/events?${plan}`} className="text-goud-licht hover:underline">Plan als {soort}-event</Link>}
    </div>
  );
}

const TABS: Tab[] = [
  { sleutel: "stemevent", label: "Stemevent" },
  { sleutel: "templates", label: "Templates" },
  { sleutel: "geplaatst", label: "Geplaatst" },
];

type Params = { template?: string; nieuw?: string; tab?: string; q?: string; soort?: string; status?: string };

export default async function BerichtenPagina({ searchParams }: { searchParams: Promise<Params> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const { template: gekozenId, nieuw, tab: tabParam } = p;
  const tab = kiesTab(TABS, tabParam ?? (gekozenId || nieuw ? "templates" : undefined));
  const [templates, verzonden, opties, emojis] = await Promise.all([
    data.templates(), data.verzondenBerichten(200), data.stemOpties(), data.serverEmojis(),
  ]);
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
        uitleg="Stel een stemevent samen uit de opties die jij kiest, of plaats een bericht uit een template. De bot zet zelf één reactie per optie onder een stembericht; leden hoeven alleen te klikken." />
      <Tabbladen tabs={TABS.map((t) => (t.sleutel === "geplaatst" ? { ...t, teller: verzonden.filter((b) => !b.message_id).length } : t))}
        actief={tab} basis="/berichten" label="Onderdelen van berichten" />

      {tab === "stemevent" && (
        <>
          <Kaart titel="Stemevent samenstellen"
            uitleg="Kies wat er op de stemlijst komt. Het bericht wordt opgebouwd uit precies die opties, per groep.">
            <StemEventOpsteller catalogus={opties} serverEmojis={emojis} />
          </Kaart>
          <Kaart titel="Optielijst beheren" className="mt-6">
            <details>
              <summary className="cursor-pointer text-sm text-tekst-2 hover:text-white">
                {opties.length} opties in {groepeer(opties).length} groepen. Opties die je niet meer gebruikt, kun je hier weghalen.
              </summary>
              <div className="mt-4 flex flex-col gap-4">
                {groepeer(opties).map((g) => (
                  <div key={g.groep}>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-tekst-2">{g.groep}</div>
                    <ul className="flex flex-wrap gap-1.5">
                      {g.opties.map((o) => (
                        <li key={o.id}>
                          <ActieFormulier actie={verwijderStemOptie} className="inline-flex items-center gap-1.5 rounded-full border border-paneel-rand py-0.5 pl-3 pr-1 text-sm">
                            <input type="hidden" name="id" value={o.id} />
                            <Emoji tekst={o.emoji} /> {o.naam}
                            <Knop variant="ghost" klein bevestig={{
                              vraag: `${o.naam} uit de lijst halen?`,
                              uitleg: "Berichten die al geplaatst zijn, blijven zoals ze zijn. Je kunt de optie later opnieuw toevoegen.",
                              ja: "Weghalen", nee: "Laten staan",
                            }}><span className="sr-only">{o.naam} weghalen</span><span aria-hidden>×</span></Knop>
                          </ActieFormulier>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          </Kaart>
        </>
      )}

      {tab === "templates" && (
      <div className="grid gap-6 xl:grid-cols-[16rem_1fr]">
        <Kaart titel="Templates" className="xl:self-start">
          <ul className="flex flex-col gap-1">
            {templates.map((t) => (
              <li key={t.id}>
                <Link href={`/berichten?tab=templates&template=${t.id}`} aria-current={t.id === gekozen?.id ? "page" : undefined}
                  className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${t.id === gekozen?.id ? "bg-goud/15 text-goud-licht" : "text-tekst hover:bg-white/5"}`}>
                  <span className="truncate">{t.naam}</span>
                  {t.soort === "poll" && <Badge soort="goud">poll</Badge>}
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/berichten?tab=templates&nieuw=1" className="mt-3 block rounded-lg border border-dashed border-paneel-rand px-3 py-2 text-center text-sm text-tekst hover:border-goud hover:text-white">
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
                {b.message_id && b.reacties.length > 0 && (
                  <div className="flex flex-wrap justify-end gap-2">
                    <ActieFormulier actie={telStemmen}>
                      <input type="hidden" name="id" value={b.id} />
                      <Knop variant="secundair" klein>Stemmen tellen</Knop>
                    </ActieFormulier>
                    {b.opties?.length ? (
                      <ActieFormulier actie={zetUitslag}>
                        <input type="hidden" name="id" value={b.id} />
                        <Knop variant="secundair" klein bevestig={{
                          vraag: "Uitslag onder het stembericht zetten?",
                          uitleg: "De bot telt de stemmen en bewerkt het stembericht in Discord: de winnaar komt eronder. Er komt geen nieuw bericht bij. Opnieuw doen vervangt de vorige uitslag.",
                          ja: "Uitslag plaatsen", nee: "Nog niet",
                        }}>{b.uitslag_op ? "Uitslag bijwerken" : "Uitslag plaatsen"}</Knop>
                      </ActieFormulier>
                    ) : null}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </Tabel>
      </Kaart>
      )}
    </>
  );
}
