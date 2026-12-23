"use client";

import { useState } from "react";

import { EmojiTekstveld } from "@/components/EmojiKiezer";
import { haalVeldtekst, vraagVeldtekst } from "@/lib/acties-veldtekst";
import { leesVeldBron, type VeldBron } from "@/lib/domein/veldtekst";

const wacht = (ms: number) => new Promise((klaar) => setTimeout(klaar, ms));

type Props = {
  id: string; name: string; label: string; serverEmojis: string[];
  vraag: VeldBron;
  /** Vaste aanwijzing voor Gemini, naast wat staff typt. */
  stijl?: string;
  /** Eén veld: wat er staat is de opdracht voor Gemini, zonder apart wensveld. */
  opdracht?: string;
  /** Met `opdracht`: mag Gemini ook op een leeg veld schrijven (er zijn al feiten). */
  leegMag?: boolean;
  /**
   * Twee knoppen zonder wensveld: een nieuwe tekst, of de huidige aanpassen met deze aanwijzing.
   * De gegevens komen uit `vraag`; mislukt het, dan blijft de eigen tekst staan.
   */
  aanpassen?: string;
  /** Wat Gemini schreef, om van een aanpassing te kunnen leren. */
  onGeschreven?: (tekst: string) => void;
  /** Gemini is aan het schrijven: dan bijvoorbeeld niet versturen. */
  onBezig?: (bezig: boolean) => void;
  rows?: number; max?: number; required?: boolean; placeholder?: string; hulp?: string;
} & ({ waarde: string; onWaarde: (w: string) => void; begin?: never } | { begin?: string; waarde?: never; onWaarde?: never });

/** Een tekstveld dat van staff is: zelf typen, of door Gemini laten vullen en daarna aanpassen. */
export function Schrijfveld({ id, name, label, serverEmojis, vraag, stijl, rows = 6, max = 1900, required, placeholder, hulp,
  opdracht, leegMag, aanpassen, onGeschreven, onBezig, waarde, onWaarde, begin = "" }: Props) {
  const [eigen, setEigen] = useState(begin);
  const tekst = waarde ?? eigen;
  const zet = onWaarde ?? setEigen;
  const [wens, setWens] = useState("");
  const [bezig, setBezig] = useState(false);
  const [melding, setMelding] = useState<string | null>(null);
  const [vorige, setVorige] = useState<string | null>(null);

  /** Vullen door een knop telt ook als wijziging: het formulier luistert naar `input`. */
  function vul(nieuw: string) {
    zet(nieuw);
    requestAnimationFrame(() => document.getElementById(id)?.dispatchEvent(new Event("input", { bubbles: true })));
  }

  async function schrijf(nieuweTekst = false) {
    setBezig(true);
    onBezig?.(true);
    setMelding(null);
    try {
      const gevraagd = await vraagVeldtekst({
        ...leesVeldBron(vraag), huidig: nieuweTekst ? "" : tekst,
        wens: opdracht ? (tekst.trim() ? opdracht : "") : [wens.trim(), nieuweTekst ? "" : aanpassen, stijl].filter(Boolean).join("\n"),
      });
      if ("fout" in gevraagd) return setMelding(gevraagd.fout);
      // De bot kijkt elke halve minuut; na ongeveer anderhalve minuut geven we op.
      for (let poging = 1; poging <= 45; poging++) {
        await wacht(2000);
        const klaar = await haalVeldtekst(gevraagd.id, poging === 45);
        if (!klaar) continue;
        // Met eigen knoppen vervangt de vaste terugvaltekst nooit wat er al staat.
        if (aanpassen && klaar.tekst && !klaar.ai) return setMelding("Gemini gaf geen tekst. Je eigen tekst staat er nog; probeer het later opnieuw.");
        if (klaar.tekst) {
          setVorige(tekst.trim() && tekst !== klaar.tekst ? tekst : null);
          const nieuw = [...klaar.tekst].slice(0, max).join("");
          vul(nieuw);
          // Bij een fout krijg je je eigen tekst terug: daar valt niets van te leren.
          if (klaar.ai) onGeschreven?.(nieuw);
        }
        const afgekapt = [...klaar.tekst].length > max ? `De tekst is afgekapt op ${max} tekens; controleer het einde.` : null;
        return setMelding([klaar.melding, afgekapt].filter(Boolean).join(" ") || null);
      }
    } catch {
      setMelding("Dat ging mis. Probeer het opnieuw of typ de tekst zelf.");
    } finally {
      setBezig(false);
      onBezig?.(false);
    }
  }

  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <EmojiTekstveld serverEmojis={serverEmojis} id={id} name={name} rows={rows} maxLength={max} required={required}
        placeholder={placeholder} className="veld text-sm" readOnly={bezig} value={tekst} onChange={(e) => zet(e.target.value)} />
      {hulp && <p className="mt-1 text-hulp text-tekst-3">{hulp}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {!opdracht && !aanpassen && (
          <input aria-label={`Wens voor Gemini bij ${label}`} className="veld min-w-0 flex-1 basis-56" maxLength={300} value={wens}
            onChange={(e) => setWens(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
            placeholder={tekst.trim() ? "Wat moet er anders? (optioneel)" : "Wat moet erin? (optioneel)"} />
        )}
        {aanpassen && bezig ? (
          <button type="button" className="knop-secundair" disabled>Gemini schrijft…</button>
        ) : aanpassen ? (
          <>
            <button type="button" className="knop-secundair" onClick={() => schrijf(true)}>Nieuwe tekst met Gemini</button>
            <button type="button" className="knop-secundair" disabled={!tekst.trim()} onClick={() => schrijf()}>Aanpassen met Gemini</button>
          </>
        ) : (
          <button type="button" className="knop-secundair" disabled={bezig || (!!opdracht && !leegMag && !tekst.trim())} onClick={() => schrijf()}>
            {bezig ? "Gemini schrijft…" : "Laat Gemini schrijven"}
          </button>
        )}
        {vorige !== null && !bezig && (
          <button type="button" className="knop-ghost" onClick={() => { vul(vorige); setVorige(null); }}>Vorige tekst terug</button>
        )}
      </div>
      <p role="status" className="mt-1 text-hulp text-let-op">{melding}</p>
    </div>
  );
}
