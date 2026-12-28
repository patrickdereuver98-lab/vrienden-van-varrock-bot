"use client";

import { EventTekstVelden } from "@/components/EventTekstVelden";
import { Schrijfveld } from "@/components/Schrijfveld";
import { prijsRegels } from "@/lib/domein/events";
import type { VeldBasis } from "@/lib/domein/veldtekst";

const ID = "bewerk-aankondiging";

/**
 * Aankondiging en latere berichten bij Aanpassen. Gemini krijgt wat er nu in het formulier staat (titel, tijden,
 * prijzen, locatie), ook als dat nog niet is opgeslagen; `basis` vult aan wat er niet in het formulier staat.
 */
export function BewerkTeksten({ basis, metric, aankondiging, teksten, serverEmojis }: {
  basis: VeldBasis; metric: string; aankondiging: string; teksten: Record<string, unknown>; serverEmojis: string[];
}) {
  const vraag = (): VeldBasis => {
    const form = (document.getElementById(ID) as HTMLTextAreaElement | null)?.form;
    if (!form) return basis;
    const fd = new FormData(form);
    const nu = (veld: string, anders = "") => (fd.has(veld) ? String(fd.get(veld)) : anders);
    return {
      ...basis, titel: nu("titel", basis.titel), wanneer: nu("start", basis.wanneer), einde: nu("eind", basis.einde),
      locatie: nu("locatie", basis.locatie),
      prijzen: prijsRegels(fd.getAll("prijs").map((p) => String(p).trim())).map((p) => `${p.plek}. ${p.prijs}`).join(", "),
    };
  };
  return (
    <>
      <Schrijfveld id={ID} name="aankondiging" label="Aankondiging" serverEmojis={serverEmojis} begin={aankondiging} rows={8}
        hulp={aankondiging ? "Precies deze tekst staat in Discord." : "Leeg laten houdt de tekst die de bot plaatste."} vraag={vraag} />
      <EventTekstVelden metric={metric} serverEmojis={serverEmojis} vraag={vraag} begin={teksten} />
    </>
  );
}
