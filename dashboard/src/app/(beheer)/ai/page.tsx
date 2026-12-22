import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DiscordKiezer } from "@/components/DiscordKiezer";
import { AiTrainen } from "@/components/AiTrainen";
import { GetalVeld } from "@/components/GetalVeld";
import { TekstEditor } from "@/components/TekstEditor";
import { Kaart, kiesTab, LegeStaat, PaginaKop, Schakelaar, Tabbladen, type Tab } from "@/components/ui";
import { slaAiLimietenOp } from "@/lib/acties";
import { leesKanaalVoorbeelden } from "@/lib/acties-eventbericht";
import { vereisEigenaar } from "@/lib/auth";
import * as data from "@/lib/data";
import { AI_FEATURE, FEATURES } from "@/lib/domein/instellingen";
import { DEFINITIES } from "@/lib/domein/teksten";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "AI" };

const TABS: Tab[] = [
  { sleutel: "limieten", label: "Aan/uit en limieten" },
  { sleutel: "opdrachten", label: "AI-opdrachten" },
  { sleutel: "trainen", label: "AI trainen" },
];

/** "Vandaag 7 van 18" uit de teller die de bot in `ai_gebruik` bijhoudt. */
function aiGebruikTekst(gebruik: unknown): string {
  if (!gebruik || typeof gebruik !== "object") return "Nog geen AI-aanroepen geteld.";
  const g = gebruik as { dag?: string; aantal?: number; max?: number };
  const max = g.max ? ` van ${g.max}` : "";
  return `Gebruikt op ${g.dag ?? "?"} (Amerikaanse dag, zoals Google telt): ${g.aantal ?? 0}${max}.`;
}

/**
 * Alle instellingen rond de AI (Gemini). Alleen de eigenaar: vereisEigenaar stuurt anderen weg,
 * en de server actions controleren het opnieuw.
 */
export default async function AiPagina({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  await vereisEigenaar();
  const p = await searchParams;
  const tab = kiesTab(TABS, p.tab);
  const [inst, opgeslagen, voorbeelden, serverEmojis, kanalen] = await Promise.all([
    data.instellingen(), data.teksten(), data.aiVoorbeelden(), data.serverEmojis(), data.serverKanalen(),
  ]);
  const zoek = (p.q ?? "").trim().toLowerCase();
  const opdrachten = DEFINITIES.filter((d) => d.groep === "ai"
    && (!zoek || [d.titel, d.uitleg, d.key].some((t) => t.toLowerCase().includes(zoek))));

  return (
    <>
      <PaginaKop titel="AI" uitleg="Gemini schrijft felicitaties, eventberichten en welkomstberichten en leest bingo- en drop-screenshots." />
      <p className="mb-5 flex items-center gap-2 text-hulp text-tekst-3">
        <ShieldCheck aria-hidden className="size-4 text-goud-diep" /> Alleen jij als eigenaar ziet en wijzigt deze pagina.
      </p>
      <Tabbladen tabs={TABS} actief={tab} basis="/ai" label="Onderdelen van AI" />

      {tab === "limieten" && (
        <Kaart titel="AI (Gemini)" className="max-w-2xl"
          uitleg="Geldt voor alle AI samen: felicitaties, eventberichten, welkom én screenshots. Is het op, dan gebruikt de bot de vaste teksten en beoordeelt de staff de screenshots.">
          <p className="mb-5 rounded-lg bg-paneel-hoog px-3 py-2 text-sm text-tekst-2">{aiGebruikTekst(inst.ai_gebruik)}</p>
          <ActieFormulier actie={slaAiLimietenOp} className="space-y-4" balk>
            <div className="border-b border-paneel-rand/60 pb-2">
              <Schakelaar naam={`feature_${AI_FEATURE}`} label={FEATURES[AI_FEATURE]} aan={inst[`feature_${AI_FEATURE}`] !== false} />
            </div>
            <GetalVeld naam="ai_max_per_dag" label="AI-aanroepen per dag (totaal)" waarde={inst.ai_max_per_dag}
              standaard={18} min={0} max={100_000} uitleg="Gratis laag van gemini-2.5-flash: 20 per dag. 0 = geen grens." />
            <GetalVeld naam="ai_max_per_minuut" label="AI-aanroepen per minuut" waarde={inst.ai_max_per_minuut}
              standaard={4} min={0} max={1000} uitleg="Gratis laag: 5 per minuut. 0 = geen grens." />
            <GetalVeld naam="bingo_max_per_dag" label="Bingo-screenshots per lid per dag" waarde={inst.bingo_max_per_dag}
              standaard={30} min={0} max={1000} />
          </ActieFormulier>
          <p className="mt-5 text-hulp text-tekst-3">Je echte quotum zie je in Google AI Studio.</p>
        </Kaart>
      )}

      {tab === "opdrachten" && (
        <>
          <p className="mb-4 max-w-3xl text-sm text-tekst-2">
            Wat de bot aan Gemini vraagt voor de korte berichtjes. Staat AI uit, of lukt het niet, dan gebruikt de bot de vaste
            teksten (Bot &gt; Teksten). Placeholders zoals {"{wie}"} vult de bot zelf in.
          </p>
          {opdrachten.length ? (
            <div className="flex flex-col gap-3">
              {opdrachten.map((d) => {
                const rij = opgeslagen[d.key];
                return (
                  <TekstEditor serverEmojis={serverEmojis} key={d.key} definitie={d} huidig={rij?.inhoud ?? d.standaard} aangepast={!!rij} open={opdrachten.length === 1}
                    info={rij ? `Aangepast ${toonTijd(rij.updated_at)} door ${rij.updated_by ?? "onbekend"}` : "Standaardtekst"} />
                );
              })}
            </div>
          ) : <LegeStaat>Geen AI-opdracht gevonden.</LegeStaat>}
        </>
      )}

      {tab === "trainen" && (
        <>
          <p className="mb-4 max-w-3xl text-sm text-tekst-2">
            Leer de AI hoe jullie het willen. Bij elke opdracht krijgt Gemini jullie voorbeelden voor die soort mee
            (tot 60, eerst die van hetzelfde soort event), en bij screenshots de lessen van de staff. Het model zelf verandert niet:
            zet je een voorbeeld uit, dan is het meteen weer weg. Aanpassingen op een AI-concept bij Events komen hier vanzelf bij.
          </p>
          <Kaart titel="Uit een Discord-kanaal inlezen" className="mb-4 max-w-2xl"
            uitleg="Kies het kanaal waar jullie aankondigingen staan. De bot bewaart de laatste 200 berichten (vanaf 120 tekens) als voorbeeld.">
            <ActieFormulier actie={leesKanaalVoorbeelden} className="flex flex-wrap items-end gap-3">
              <div className="min-w-60 flex-1">
                <label className="label" htmlFor="kanaal_id">Kanaal</label>
                <DiscordKiezer id="kanaal_id" naam="kanaal_id" soort="kanaal" waarde=""
                  opties={kanalen.map((k) => ({ id: k.id, naam: k.naam, groep: k.categorie || undefined }))} />
              </div>
              <Knop>Inlezen</Knop>
            </ActieFormulier>
          </Kaart>
          <AiTrainen voorbeelden={voorbeelden} serverEmojis={serverEmojis} />
        </>
      )}
    </>
  );
}
