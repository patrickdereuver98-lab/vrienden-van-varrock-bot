"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DiscordTekst } from "@/components/DiscordTekst";
import { EmojiTekstveld } from "@/components/EmojiKiezer";
import { Badge, Kaart } from "@/components/ui";
import { VerversTerwijl } from "@/components/VerversTerwijl";
import { bewaarOfVerstuur, gooiBerichtWeg, herschrijfBericht } from "@/lib/acties-concept";
import type { AiConcept } from "@/lib/domein/ai";
import { lengte, maxBericht, ontbrekendeOpties, type ConceptInvoer } from "@/lib/domein/bericht";
import { KANALEN } from "@/lib/domein/instellingen";
import { KANAAL_KEUZES } from "@/lib/domein/templates";

function Weggooien({ id }: { id: string }) {
  return (
    <ActieFormulier actie={gooiBerichtWeg} stil>
      <input type="hidden" name="id" value={id} />
      <Knop variant="ghost" klein bevestig={{ vraag: "Concept weggooien?", uitleg: "Er is nog niets verstuurd. Je kunt het concept niet terughalen.", ja: "Weggooien", nee: "Bewaren" }}>
        Weggooien
      </Knop>
    </ActieFormulier>
  );
}

/** Wat Gemini schreef: aanpassen, laten herschrijven of versturen. */
export function BerichtConcept({ concept, invoer, hangt, serverEmojis }: {
  concept: AiConcept; invoer: ConceptInvoer; hangt: boolean; serverEmojis: string[];
}) {
  const [tekst, setTekst] = useState(concept.tekst ?? invoer.vaste_tekst);
  const [kanaal, setKanaal] = useState("events");
  // Bewaard of herschreven: neem de tekst van de server over (bv. :tada: is dan 🎉).
  const [vorige, setVorige] = useState(concept.tekst);
  if (concept.tekst !== vorige) {
    setVorige(concept.tekst);
    setTekst(concept.tekst ?? invoer.vaste_tekst);
  }
  const titel = invoer.titel || invoer.soort_event;
  const opties = invoer.stemmen ? invoer.opties : [];
  const mist = ontbrekendeOpties(tekst, opties);
  const maximum = maxBericht(invoer.stemmen);

  if (concept.status === "schrijven") {
    return (
      <Kaart titel={titel}>
        <VerversTerwijl bezig />
        <p role="status" className="flex items-center gap-2 text-sm text-tekst-2">
          <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
          Gemini schrijft {invoer.stemmen ? "de poll" : "het bericht"}. Dit duurt meestal minder dan een halve minuut.
        </p>
        {hangt && (
          <div className="mt-3 grid gap-2">
            <p className="text-sm text-let-op">Dit duurt langer dan normaal. Kijk bij Bot &gt; Status of de bot aan staat, of gooi het concept weg en vraag het opnieuw.</p>
            <Weggooien id={concept.id} />
          </div>
        )}
      </Kaart>
    );
  }
  return (
    <Kaart titel={titel} actie={<Badge soort={invoer.stemmen ? "goud" : "neutraal"}>{invoer.stemmen ? "poll" : "bericht"}</Badge>}>
      {concept.fout && <p className="mb-3 text-sm text-let-op">{concept.fout}</p>}
      <DiscordTekst tekst={tekst} reacties={opties.map((o) => o.emoji)} />
      <ActieFormulier actie={bewaarOfVerstuur} className="mt-4 flex flex-col gap-3" bewaak>
        <input type="hidden" name="id" value={concept.id} />
        <div>
          <div className="flex items-end justify-between gap-2">
            <label className="label" htmlFor={`tekst-${concept.id}`}>Tekst aanpassen</label>
            <span className={`mb-1 text-hulp ${lengte(tekst) > maximum ? "text-fout" : "text-tekst-3"}`}>{lengte(tekst)} / {maximum}</span>
          </div>
          <EmojiTekstveld serverEmojis={serverEmojis} id={`tekst-${concept.id}`} name="tekst" rows={12} className="veld text-sm leading-relaxed"
            value={tekst} onChange={(e) => setTekst(e.target.value)} />
        </div>
        {mist.length > 0 && <p className="text-sm text-let-op">De emoji van {mist.join(", ")} staat niet meer in de tekst, maar komt wel als reactie onder het bericht.</p>}
        <label className="flex min-h-11 items-center gap-2 text-sm text-tekst">
          <input type="checkbox" name="leren" value="ja" defaultChecked className="size-4 accent-schild" />
          Leer de AI van mijn aanpassing
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-40 flex-1">
            <label className="label" htmlFor={`kanaal-${concept.id}`}>Kanaal</label>
            <select id={`kanaal-${concept.id}`} name="kanaal" className="veld" value={kanaal} onChange={(e) => setKanaal(e.target.value)}>
              {KANAAL_KEUZES.map((k) => <option key={k} value={k}>{KANALEN[k] ?? k}</option>)}
            </select>
          </div>
          <Knop naam="actie" waarde="versturen" uit={!tekst.trim() || lengte(tekst) > maximum} bevestig={{
            vraag: `Versturen naar ${KANALEN[kanaal] ?? kanaal}?`, uitleg: "Het bericht staat binnen 30 seconden in Discord.",
            ja: "Versturen", nee: "Nog niet",
          }}>Versturen naar Discord</Knop>
          <Knop variant="secundair" naam="actie" waarde="bewaren">Bewaren</Knop>
        </div>
      </ActieFormulier>
      <div className="mt-4 flex flex-col gap-3 border-t border-paneel-rand pt-4">
        <ActieFormulier actie={herschrijfBericht} className="flex flex-col gap-2">
          <input type="hidden" name="id" value={concept.id} />
          <input type="hidden" name="tekst" value={tekst} />
          <label className="label mb-0" htmlFor={`anders-${concept.id}`}>Of laat Gemini het herschrijven</label>
          <div className="flex flex-wrap gap-2">
            <input id={`anders-${concept.id}`} name="aanpassing" maxLength={500} className="veld min-w-48 flex-1" placeholder="bv. korter, meer emoji, begin met de prijzen" />
            <Knop variant="secundair">Herschrijven</Knop>
          </div>
        </ActieFormulier>
        <Weggooien id={concept.id} />
      </div>
    </Kaart>
  );
}
