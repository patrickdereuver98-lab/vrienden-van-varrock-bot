import { Loader2, Sparkles } from "lucide-react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { EmojiTekstveld } from "@/components/EmojiKiezer";
import { VerversTerwijl } from "@/components/VerversTerwijl";
import { gooiConceptWeg, plaatsConcept, vraagConcept } from "@/lib/acties-eventbericht";
import type { AiConcept } from "@/lib/domein/ai";

/**
 * Extra eventbericht met AI: eerst een concept dat staff kan aanpassen, pas daarna naar #events.
 * Een aangepaste tekst wordt (als het vinkje aan staat) een voorbeeld waar de AI van leert.
 */
export function AiBericht({ eventId, concept, hangt, serverEmojis, open = false }: {
  eventId: string; serverEmojis: string[]; concept: AiConcept | null;
  /** Het concept staat al minstens 5 minuten op schrijven/plaatsen: laat staff het weggooien. */
  hangt: boolean;
  /** Meteen uitgeklapt, als dit het enige op het scherm is. */
  open?: boolean;
}) {
  const bezig = concept?.status === "schrijven" || concept?.status === "plaatsen";
  return (
    <details className="pt-1" open={open || !!concept}>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-tekst-2 hover:text-tekst">
        <Sparkles aria-hidden className="size-4" /> Extra bericht met AI…
      </summary>
      <VerversTerwijl bezig={bezig} />

      {concept?.status === "schrijven" && (
        <p role="status" className="mt-2 flex items-center gap-2 text-sm text-tekst-2">
          <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
          De bot schrijft het concept{concept.wens ? ` (“${concept.wens}”)` : ""}. Het verschijnt hier vanzelf.
        </p>
      )}

      {concept?.status === "plaatsen" && (
        <p role="status" className="mt-2 flex items-center gap-2 text-sm text-tekst-2">
          <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> De bot plaatst het bericht in #events…
        </p>
      )}

      {bezig && hangt && concept && (
        <div className="mt-2 grid gap-2">
          <p className="text-sm text-let-op">Dit duurt langer dan normaal. Staat de bot aan (zie Verbindingen)? Je kunt het concept weggooien en opnieuw vragen.</p>
          <ActieFormulier actie={gooiConceptWeg} stil>
            <input type="hidden" name="id" value={concept.id} />
            <Knop variant="secundair" klein>Weggooien</Knop>
          </ActieFormulier>
        </div>
      )}

      {concept?.status === "geplaatst" && (
        <p role="status" className="mt-2 text-sm text-goed">Geplaatst in #events.</p>
      )}

      {concept?.status === "klaar" && (
        <div className="mt-2 grid gap-3">
          {concept.fout && <p className="text-sm text-let-op">{concept.fout}</p>}
          <ActieFormulier actie={plaatsConcept} className="grid gap-3" bewaak>
            <input type="hidden" name="id" value={concept.id} />
            <div>
              <label className="label" htmlFor={`ai-tekst-${concept.id}`}>Concept (pas aan wat je wilt)</label>
              <EmojiTekstveld serverEmojis={serverEmojis} id={`ai-tekst-${concept.id}`} name="tekst" rows={7} maxLength={1900}
                defaultValue={concept.tekst ?? ""} className="veld text-sm leading-relaxed" />
              <p className="mt-1 text-hulp text-tekst-3">Onder de tekst zet de bot zelf de wiki-link, start, einde en prijzen.</p>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm text-tekst">
              <input type="checkbox" name="leren" value="ja" defaultChecked className="size-4 accent-schild" />
              Leer de AI van mijn aanpassing
            </label>
            <div className="flex flex-wrap gap-2">
              <Knop>Plaatsen in #events</Knop>
            </div>
          </ActieFormulier>
          <ActieFormulier actie={gooiConceptWeg} stil>
            <input type="hidden" name="id" value={concept.id} />
            <Knop variant="ghost" klein>Weggooien</Knop>
          </ActieFormulier>
        </div>
      )}

      {!bezig && (
        <ActieFormulier actie={vraagConcept} className="mt-3 grid gap-3">
          <input type="hidden" name="event_id" value={eventId} />
          <div>
            <label className="label" htmlFor={`ai-wens-${eventId}`}>Wens (optioneel)</label>
            <input id={`ai-wens-${eventId}`} name="wens" maxLength={300} className="veld"
              placeholder="bv. grappig, noem dat het de laatste dag is" />
          </div>
          <div>
            <Knop variant="secundair">{concept?.status === "klaar" ? "Opnieuw laten schrijven" : "Concept laten schrijven"}</Knop>
          </div>
          <p className="text-hulp text-tekst-3">Er gaat nog niets naar Discord: je ziet eerst het concept en kunt het aanpassen.</p>
        </ActieFormulier>
      )}
    </details>
  );
}
