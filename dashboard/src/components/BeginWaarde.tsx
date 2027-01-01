"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Verborgen veld met wat er stond toen je begon te typen in `veldId`, zodat de server ziet of een collega het
 * intussen heeft aangepast. Ververst de pagina terwijl jij tekst open hebt staan, dan blijft de oude waarde staan.
 */
export function BeginWaarde({ naam, waarde, veldId }: { naam: string; waarde: string; veldId: string }) {
  const veld = useRef<HTMLInputElement>(null);
  const [begin] = useState(waarde);
  const verstuurd = useRef(false);

  useEffect(() => {
    const tekst = document.getElementById(veldId);
    const form = veld.current?.form;
    const typ = () => { verstuurd.current = false; };
    const stuur = () => { verstuurd.current = true; };
    tekst?.addEventListener("input", typ);
    form?.addEventListener("submit", stuur);
    return () => {
      tekst?.removeEventListener("input", typ);
      form?.removeEventListener("submit", stuur);
    };
  }, [veldId]);

  useEffect(() => {
    const tekst = document.getElementById(veldId) as HTMLTextAreaElement | null;
    // Ongewijzigde tekst loopt mee met de server; na zelf bewaren is de nieuwe stand ook jouw stand.
    if (veld.current && (verstuurd.current || tekst?.value === waarde)) veld.current.value = waarde;
  }, [waarde, veldId]);

  return <input ref={veld} type="hidden" name={naam} defaultValue={begin} />;
}
