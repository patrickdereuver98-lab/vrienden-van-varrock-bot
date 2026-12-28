import { ArrowRight, Check, CircleAlert, Sparkles } from "lucide-react";

import { BeginWaarde } from "@/components/BeginWaarde";
import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { GrootteKiezer, KaartRaster } from "@/components/Bingo";
import { BingoPlanning } from "@/components/BingoPlanning";
import { DiscordKiezer } from "@/components/DiscordKiezer";
import { ItemZoeker } from "@/components/ItemZoeker";
import { BingoStartbericht } from "@/components/BingoStartbericht";
import { TeamIndeler } from "@/components/TeamIndeler";
import { Badge, Kaart, Melding, Schakelaar } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import {
  bingoActie, leesKaart, slaAchtergrondOp, slaBingoOp, slaHerkenningOp, slaKanaalKeuzeOp, slaVakjesOp, teamKanalenActie,
  verwijderBingo, wisVoorstel,
} from "@/lib/acties-bingo";
import { utcNaarLokaalVeld } from "@/lib/domein/tijd";
import * as data from "@/lib/data";
import {
  TEAM_KANALEN, heeftKanalen, kanalenCompleet, heleClan, itemsVan, opzetStappen, startProblemen, vakjesAlsTekst, volgendeStap,
  type Stap, type StapSleutel,
} from "@/lib/domein/bingo";
import { BOSSES, metricLabel } from "@/lib/domein/osrs";
import { bossesOpKaart } from "@/lib/domein/teamindeling";
import { toonTijd } from "@/lib/domein/tijd";
import { icoonUrl, wikiPagina } from "@/lib/domein/wiki";

type Detail = data.BingoDetail;

/** De stappen bovenaan: waar je bent, wat klaar is en wat er nog mist. */
function StappenBalk({ stappen, actief, basis }: { stappen: Stap[]; actief: StapSleutel; basis: string }) {
  return (
    <nav aria-label="Stappen om de bingo op te zetten" className="mb-6">
      <ol className="grid grid-cols-5 gap-1.5 md:gap-2">
        {stappen.map((s, i) => {
          const nu = s.sleutel === actief;
          return (
            <li key={s.sleutel}>
              <SnelLink href={`${basis}?tab=opzet&stap=${s.sleutel}`} scroll={false} aria-current={nu ? "step" : undefined}
                className={`relative flex h-full min-h-14 flex-col items-center gap-1.5 rounded-xl border px-1 py-2 text-center transition md:flex-row md:gap-3 md:px-3 md:text-left ${
                  nu ? "border-merk bg-goud-zacht" : "border-paneel-rand bg-paneel hover:border-tekst-3"}`}>
                <span className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                  s.klaar ? "border-schild bg-schild text-white" : nu ? "border-merk text-merk" : "border-paneel-rand text-tekst-3"}`}>
                  {s.klaar ? <><Check aria-hidden className="size-4" /><span className="sr-only">Klaar:</span></> : i + 1}
                </span>
                <span className="min-w-0 max-w-full">
                  <span className={`block text-xs font-medium md:text-sm text-tekst`}>{s.label}</span>
                  <span className="hidden truncate text-hulp text-tekst-3 md:block">{s.uitleg}</span>
                </span>
              </SnelLink>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Opslaan, en voor de start ook meteen door naar de volgende stap. */
function Opslaan({ verder, concept }: { verder: StapSleutel; concept: boolean }) {
  return concept
    ? <Knop naam="verder" waarde={verder}>Opslaan en verder<ArrowRight aria-hidden className="size-4" /></Knop>
    : <Knop>Opslaan</Knop>;
}

function StapKaart({ detail: { bingo, vakjes } }: { detail: Detail }) {
  const concept = bingo.status === "concept";
  return (
    <Kaart titel="Naam, grid, tijd en prijzen" className="max-w-2xl"
      uitleg={concept ? "Hoe heet de bingo en hoe groot wordt de kaart?" : "De grootte staat vast zodra de bingo is gestart."}>
      <ActieFormulier actie={slaBingoOp} className="space-y-5" bewaak>
        <input type="hidden" name="id" value={bingo.id} />
        <div><label className="label" htmlFor="b-titel">Titel</label>
          <input id="b-titel" name="titel" defaultValue={bingo.titel} maxLength={80} required className="veld" /></div>
        <GrootteKiezer waarde={bingo.grootte} uit={!concept} />
        {concept && vakjes.length > 0 && (
          <p className="text-hulp text-tekst-3">Maak je de kaart kleiner, dan vervallen de laatste tegels.</p>
        )}
        <BingoPlanning start={bingo.start_op} eind={bingo.eind_op} prijzen={bingo.prijzen} />
        <Opslaan verder="items" concept={concept} />
      </ActieFormulier>
    </Kaart>
  );
}

async function StapItems({ detail: { bingo, vakjes, achtergrond } }: { detail: Detail }) {
  const nodig = bingo.grootte * bingo.grootte;
  const concept = bingo.status === "concept";
  const bekend = achtergrond ? new Map<string, string>() : await data.itemIconen(vakjes.map((v) => itemsVan(v)[0]?.naam ?? ""));
  const iconen = Object.fromEntries(vakjes.flatMap((v) => {
    const url = icoonUrl(bekend.get((itemsVan(v)[0]?.naam ?? "").toLowerCase()));
    return url ? [[v.id, url]] : [];
  }));
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-6">
        {bingo.voorstel && bingo.status !== "afgelopen" && (
          <Kaart titel="Voorstel van de AI" uitleg="Gemini las deze tegels uit het kaartplaatje. Kijk vooral de regels met '# controleren' na: kleine plaatjes worden makkelijk verwisseld. Opslaan vervangt de huidige tegels.">
            <ActieFormulier actie={slaVakjesOp} className="space-y-3">
              <input type="hidden" name="id" value={bingo.id} />
              <input type="hidden" name="voorstel_wissen" value="ja" />
              <input type="hidden" name="vakjes_was" value={vakjesAlsTekst(vakjes)} />
              <textarea name="vakjes" rows={Math.min(16, Math.max(8, bingo.grootte * bingo.grootte))} defaultValue={bingo.voorstel}
                aria-label="Voorstel voor de tegels" className="veld font-mono text-xs leading-relaxed" />
              <Knop>Voorstel als tegels opslaan</Knop>
            </ActieFormulier>
            <ActieFormulier actie={wisVoorstel} className="mt-2">
              <input type="hidden" name="id" value={bingo.id} />
              <button type="submit" className="text-sm text-tekst-3 hover:text-tekst">Voorstel weggooien</button>
            </ActieFormulier>
          </Kaart>
        )}
        <Kaart titel={`Tegels (${vakjes.length} van ${nodig})`} uitleg="Zoek items of kies ze uit de droptabel van een boss; ze komen op de eerste vrije plek. Typen kan ook: één tegel per regel.">
          {bingo.status !== "afgelopen" && (
            <ItemZoeker tekstvakId={`tegels-${bingo.id}`} grootte={bingo.grootte}
              bosses={BOSSES.map((b) => ({ waarde: b, label: metricLabel(b) }))} />
          )}
          {bingo.status === "actief" && (
            <p className="mb-3 text-hulp text-let-op">
              De bingo loopt. Geef je een tegel andere items, dan vervallen de vinkjes die zonder item op die tegel zijn gezet.
            </p>
          )}
          <ActieFormulier actie={slaVakjesOp} className="space-y-3" bewaak>
            <input type="hidden" name="id" value={bingo.id} />
            <BeginWaarde naam="vakjes_was" waarde={vakjesAlsTekst(vakjes)} veldId={`tegels-${bingo.id}`} />
            <textarea id={`tegels-${bingo.id}`} name="vakjes" rows={Math.min(16, Math.max(8, nodig))} defaultValue={vakjesAlsTekst(vakjes)}
              aria-label="Tegels, één per regel" placeholder={"1. Dragon warhammer\n2. Berserker ring + Archers ring\n3. 3x Black mask"}
              className="veld font-mono text-xs leading-relaxed" disabled={bingo.status === "afgelopen"} />
            <details className="rounded-lg bg-paneel-hoog px-3 py-2 text-hulp text-tekst-2">
              <summary className="cursor-pointer text-tekst">Meer dan één item op een tegel? Zo schrijf je dat</summary>
              <ul className="mt-2 grid gap-1">
                <li><code className="text-tekst">5. 3x Black mask</code>: aantal</li>
                <li><code className="text-tekst">7. Dragon axe / Dragon dagger</code>: een van (Or, Any, Any Piece)</li>
                <li><code className="text-tekst">2. Berserker ring + Archers ring</code>: allemaal nodig (+, Set)</li>
                <li><code className="text-tekst">13. Mix set: Helm A / Helm B + Body A / Body B</code>: titel voor de dubbele punt</li>
                <li><code className="text-tekst">19. Any set: A + B ; C + D</code>: een complete set naar keuze</li>
                <li><code className="text-tekst">Twisted bow | tbow</code>: andere naam; alles na <code className="text-tekst">#</code> is commentaar</li>
              </ul>
            </details>
            {bingo.status !== "afgelopen" && <Opslaan verder="teams" concept={concept} />}
          </ActieFormulier>
        </Kaart>
      </div>
      <div className="flex min-w-0 flex-col gap-6">
        <Kaart titel="Zo ziet de kaart eruit" uitleg="Volgens de laatst opgeslagen tegels.">
          <KaartRaster bingoId={bingo.id} teamId="" grootte={bingo.grootte} vakjes={vakjes} standen={new Map()} bewerkbaar={false}
            iconen={iconen} achtergrond={achtergrond ? { url: achtergrond, kop: bingo.achtergrond_kop } : null} />
        </Kaart>
        <Kaart titel="Kaartplaatje" uitleg="Optioneel. Upload je eigen bingokaart; de bot tekent de voortgang er dan overheen, en Gemini kan de tegels voor je voorstellen.">
          {achtergrond && (
            // eslint-disable-next-line @next/next/no-img-element -- tijdelijke Supabase-link
            <img src={achtergrond} alt="Geüpload kaartplaatje" className="mb-3 max-h-80 rounded-lg border border-paneel-rand object-contain" />
          )}
          <ActieFormulier actie={slaAchtergrondOp} className="space-y-3">
            <input type="hidden" name="id" value={bingo.id} />
            <div><label className="label" htmlFor="b-plaatje">{achtergrond ? "Ander plaatje" : "Plaatje"} (PNG, JPG of WebP, max. 3,5 MB)</label>
              <input id="b-plaatje" name="plaatje" type="file" accept="image/png,image/jpeg,image/webp" className="veld" /></div>
            <label className="flex items-start gap-3 text-sm text-tekst">
              <input type="checkbox" name="kop" defaultChecked={achtergrond ? bingo.achtergrond_kop : true} className="mt-0.5 size-4 accent-schild" />
              <span>Bovenaan staat een kopregel (bv. B I N G O)<span className="block text-hulp text-tekst-3">Dan telt de bovenste rij niet als tegels.</span></span>
            </label>
            <Knop variant="secundair">{achtergrond ? "Opslaan" : "Uploaden"}</Knop>
          </ActieFormulier>
          {achtergrond && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-paneel-rand pt-4">
              <ActieFormulier actie={leesKaart}>
                <input type="hidden" name="id" value={bingo.id} />
                <Knop variant="secundair"><Sparkles aria-hidden className="size-4" />Tegels laten voorstellen door AI</Knop>
              </ActieFormulier>
              <ActieFormulier actie={slaAchtergrondOp}>
                <input type="hidden" name="id" value={bingo.id} />
                <Knop naam="actie" waarde="verwijder" variant="gevaar" bevestig={{
                  vraag: "Kaartplaatje verwijderen?",
                  uitleg: "De bot tekent de kaart daarna weer zelf. De tegels blijven staan.",
                  ja: "Plaatje verwijderen", nee: "Bewaren",
                }}>Plaatje verwijderen</Knop>
              </ActieFormulier>
            </div>
          )}
        </Kaart>
      </div>
    </div>
  );
}

async function StapTeams({ detail: { bingo, vakjes, teams, goedgekeurd } }: { detail: Detail }) {
  const bossOpties = BOSSES.map((b) => ({ sleutel: b, label: metricLabel(b), pagina: wikiPagina(b) }));
  const [rijen, dropNamen, rollen] = await Promise.all([data.lidStats(), data.dropNamen(), data.serverRollen()]);
  const kaartBosses = bossesOpKaart(vakjes.flatMap((v) => [v.naam, ...itemsVan(v).map((i) => i.naam)]), dropNamen, bossOpties);
  const { waarden } = await data.womWaarden(["ehb", "ehp", ...kaartBosses]);
  const gescoord = new Set(goedgekeurd.map((i) => i.team_id));
  return (
    <TeamIndeler key={teams.map((t) => `${t.id}:${t.naam}:${t.rol_id}:${t.leden.join(",")}`).join("|")} bingoId={bingo.id}
      teams={teams.map((t) => ({ id: t.id, naam: t.naam, rol_id: t.rol_id, leden: t.leden, vast: heeftKanalen(t) || gescoord.has(t.id) }))}
      rijen={rijen} wom={waarden} kaartBosses={kaartBosses} bossOpties={bossOpties.map(({ sleutel, label }) => ({ sleutel, label }))}
      rollen={rollen.map((r) => ({ id: r.id, naam: r.naam }))} bewerkbaar={bingo.status !== "afgelopen"} concept={bingo.status === "concept"} />
  );
}

const TAAK: Record<string, { soort: "goed" | "fout" | "neutraal"; label: string }> = {
  wachtend: { soort: "neutraal", label: "wacht op de bot" }, bezig: { soort: "neutraal", label: "bezig" },
  klaar: { soort: "goed", label: "gelukt" }, fout: { soort: "fout", label: "mislukt" },
};

async function StapKanalen({ detail: { bingo, teams } }: { detail: Detail }) {
  const [taak, staffrol, rollen] = await Promise.all([data.laatsteKanalenTaak(bingo.id), data.bingoStaffRol(), data.serverRollen()]);
  const concept = bingo.status === "concept";
  const aanwezig = teams.some(heeftKanalen);
  const compleet = teams.length > 0 && teams.every(kanalenCompleet);
  const samen = heleClan(teams);
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Kaart titel="Eigen kanalen per team" className="xl:self-start"
        uitleg="Per team een informatiekanaal met de kaart, een inleverkanaal, een teamchat en een voicekanaal. Alleen de teamleden en staff zien ze.">
        <ActieFormulier actie={slaKanaalKeuzeOp} className="space-y-4" bewaak>
          <input type="hidden" name="id" value={bingo.id} />
          <Schakelaar naam="team_kanalen" label="Teamkanalen maken" aan={bingo.team_kanalen}
            uitleg="De bot maakt ze bij de start. Uit: alles gaat via #bingo." />
          <div>
            <label className="label" htmlFor="b-staffrol">Staff die meekijkt: vanaf deze rol en hoger</label>
            <DiscordKiezer id="b-staffrol" naam="staffrol" soort="rol" waarde={staffrol} leeg="Standaard: General en hoger"
              opties={rollen.map((r) => ({ id: r.id, naam: r.naam }))} />
          </div>
          <Opslaan verder="starten" concept={concept} />
        </ActieFormulier>
        <p className="mt-4 border-t border-paneel-rand pt-4 text-hulp text-tekst-3">
          De rol van de bot heeft in Discord de rechten Kanalen beheren, Rollen beheren en Verbinden nodig.
          Verander je de indeling later, dan past de bot de rechten aan; rechten die je zelf op deze kanalen zet, vervallen dan.
        </p>
      </Kaart>

      <Kaart titel="In Discord" className="xl:self-start"
        uitleg={samen ? "De hele clan speelt in één team. Eigen kanalen zijn dan niet nodig." : undefined}>
        {!samen && (
          <ul className="divide-y divide-paneel-rand/70">
            {teams.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm first:pt-0">
                <span className="font-medium text-tekst">{t.naam}</span>
                <span className="flex flex-wrap gap-1.5">
                  {TEAM_KANALEN.map(({ soort, label }) => (
                    <Badge key={soort} soort={t.kanalen?.[soort] ? "goed" : "neutraal"}>{label}{t.kanalen?.[soort] ? "" : ": nog niet"}</Badge>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
        {taak && (
          <p className="mt-3 text-sm text-tekst-2">
            <Badge soort={TAAK[taak.status]?.soort ?? "neutraal"}>{TAAK[taak.status]?.label ?? taak.status}</Badge>{" "}
            {taak.resultaat} <span className="text-tekst-3">({toonTijd(taak.created_at, "kort")})</span>
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {!samen && bingo.status !== "afgelopen" && (
            <ActieFormulier actie={teamKanalenActie}>
              <input type="hidden" name="id" value={bingo.id} />
              <Knop naam="actie" waarde="maak" variant="secundair">{compleet ? "Rechten opnieuw zetten" : concept ? "Nu al aanmaken" : "Kanalen aanmaken"}</Knop>
            </ActieFormulier>
          )}
          {aanwezig && bingo.status !== "actief" && (
            <ActieFormulier actie={teamKanalenActie}>
              <input type="hidden" name="id" value={bingo.id} />
              <Knop naam="actie" waarde="verwijder" variant="gevaar" bevestig={{
                vraag: "Alle teamkanalen verwijderen?",
                uitleg: "De kanalen en alle berichten erin verdwijnen uit Discord. Dit kun je niet terugdraaien.",
                ja: "Kanalen verwijderen", nee: "Bewaren",
              }}>Teamkanalen verwijderen</Knop>
            </ActieFormulier>
          )}
        </div>
      </Kaart>
    </div>
  );
}

async function StapStarten({ detail: { bingo, vakjes, teams }, stappen, feature, kanaal }: {
  detail: Detail; stappen: Stap[]; feature: boolean; kanaal: boolean;
}) {
  const problemen = startProblemen({ ...bingo, aankondiging: "in het formulier" }, vakjes, teams);
  const concept = bingo.status === "concept";
  const serverEmojis = concept ? await data.serverEmojis() : [];
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {concept && (
        <Kaart titel="Klaar om te starten?" className="xl:self-start"
          uitleg="Na de start plaatst de bot de kaarten en het live scorebord in Discord en leest hij screenshots.">
          {!feature && <Melding soort="waarschuwing">PvM-bingo staat uit bij Events &gt; Instellingen; de bot verwerkt dan geen screenshots.</Melding>}
          {!kanaal && (
            <Melding soort="waarschuwing">
              Er is nog geen #bingo-kanaal voor het scorebord (<SnelLink href="/instellingen?tab=kanalen" className="underline">Instellingen</SnelLink>).
            </Melding>
          )}
          <ul className="mb-5 divide-y divide-paneel-rand/70">
            {stappen.filter((s) => s.sleutel !== "starten").map((s) => (
              <li key={s.sleutel}>
                <SnelLink href={`/bingo/${bingo.id}?tab=opzet&stap=${s.sleutel}`} className="flex min-h-11 items-center gap-3 py-2 text-sm hover:text-tekst">
                  {s.klaar ? <Check aria-hidden className="size-4 text-goed" /> : <CircleAlert aria-hidden className="size-4 text-let-op" />}
                  <span className="font-medium text-tekst">{s.label}</span>
                  <span className="ml-auto text-tekst-2">{s.uitleg}</span>
                </SnelLink>
              </li>
            ))}
          </ul>
          {problemen.length > 0 && <p className="mb-3 text-sm text-let-op">{problemen.join(" ")}</p>}
          <ActieFormulier actie={bingoActie} className="space-y-3" bewaak>
            <input type="hidden" name="id" value={bingo.id} />
            <BingoStartbericht titel={bingo.titel} begin={bingo.aankondiging ?? ""} serverEmojis={serverEmojis}
              einde={bingo.eind_op ? utcNaarLokaalVeld(bingo.eind_op) : ""} prijzen={(bingo.prijzen ?? []).join(", ")} />
            <p className="text-hulp text-tekst-3">Bij de start plaatst de bot precies deze tekst in #bingo, met daarna de kaarten.</p>
            <Knop naam="actie" waarde="tekst" variant="secundair">Tekst bewaren</Knop>
            <Knop naam="actie" waarde="start" uit={problemen.length > 0} bevestig={{
              vraag: `${bingo.titel} starten?`,
              uitleg: "De bot plaatst meteen de kaarten en het scorebord in Discord. Starten kun je niet terugdraaien, en de grootte staat daarna vast.",
              ja: "Bingo starten", nee: "Nog niet",
            }}>Bingo starten</Knop>
          </ActieFormulier>
        </Kaart>
      )}
      <div className="flex flex-col gap-6">
        <Kaart titel="Screenshots herkennen" uitleg="Een item dat niet op de kaart staat, keurt de bot altijd zelf af.">
          <ActieFormulier actie={slaHerkenningOp} className="space-y-4" bewaak>
            <input type="hidden" name="id" value={bingo.id} />
            <Schakelaar naam="automatisch" label="AI mag zelf afvinken" aan={bingo.automatisch}
              uitleg="Uit: staff keurt elke herkende drop goed bij Nakijken." />
            <div><label className="label" htmlFor="b-drempel">Minimale zekerheid om zelf af te vinken (%)</label>
              <input id="b-drempel" name="drempel" type="number" min={50} max={100} defaultValue={Math.round(bingo.drempel * 100)} className="veld max-w-32" /></div>
            <Knop variant="secundair">Opslaan</Knop>
          </ActieFormulier>
        </Kaart>
        {bingo.status !== "actief" && (
          <ActieFormulier actie={verwijderBingo}>
            <input type="hidden" name="id" value={bingo.id} />
            <Knop variant="gevaar" bevestig={{
              vraag: `${bingo.titel} verwijderen?`,
              uitleg: "De kaart, de teams en alle inzendingen gaan weg. Dit kun je niet terugdraaien.",
              ja: "Bingo verwijderen", nee: "Bewaren",
            }}>Bingo verwijderen</Knop>
          </ActieFormulier>
        )}
      </div>
    </div>
  );
}

/** De bingo opzetten in vijf stappen: kaart, items, teams, kanalen, starten. */
export function Opzet({ detail, stap, feature, kanaal }: { detail: Detail; stap?: string; feature: boolean; kanaal: boolean }) {
  const { bingo, vakjes, teams } = detail;
  const stappen = opzetStappen(bingo, vakjes, teams);
  const actief = stappen.find((s) => s.sleutel === stap)?.sleutel ?? (bingo.status === "concept" ? volgendeStap(stappen) : "kaart");
  return (
    <>
      <StappenBalk stappen={stappen} actief={actief} basis={`/bingo/${bingo.id}`} />
      {actief === "kaart" && <StapKaart detail={detail} />}
      {actief === "items" && <StapItems detail={detail} />}
      {actief === "teams" && <StapTeams detail={detail} />}
      {actief === "kanalen" && <StapKanalen detail={detail} />}
      {actief === "starten" && <StapStarten detail={detail} stappen={stappen} feature={feature} kanaal={kanaal} />}
    </>
  );
}
