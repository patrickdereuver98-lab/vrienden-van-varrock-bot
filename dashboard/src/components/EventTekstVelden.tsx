"use client";

import { Schrijfveld } from "@/components/Schrijfveld";
import { MAX_EVENTTEKST, tekstenVoor } from "@/lib/domein/eventteksten";
import type { VeldVraag } from "@/lib/domein/veldtekst";

/** De latere berichten van een event zelf schrijven. Leeg laten = de bot doet het. */
export function EventTekstVelden({ metric, begin = {}, serverEmojis, vraag }: {
  metric: string; begin?: Record<string, unknown>; serverEmojis: string[];
  vraag: () => Omit<VeldVraag, "wens" | "huidig">;
}) {
  const ingevuld = Object.values(begin).some(Boolean);
  return (
    <details open={ingevuld} className="rounded-lg border border-paneel-rand px-3 py-1">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">
        {metric ? "Herinneringen en uitslag zelf schrijven (optioneel)" : "Herinnering zelf schrijven (optioneel)"}
      </summary>
      <div className="space-y-5 pb-3 pt-2">
        <p className="text-hulp text-tekst-3">Laat een veld leeg en de bot schrijft dat bericht zelf.</p>
        {tekstenVoor(metric).map((t) => (
          <Schrijfveld key={t.sleutel} id={`tekst-${t.sleutel}`} name={`tekst_${t.sleutel}`} label={t.label} rows={3} max={MAX_EVENTTEKST}
            serverEmojis={serverEmojis} begin={String(begin[t.sleutel] ?? "")} hulp={t.hulp}
            stijl={`Schrijf alleen dit bericht (${t.label.toLowerCase()}), kort.${t.code ? ` Gebruik ${t.code} letterlijk als je die naam noemt.` : ""}`}
            vraag={() => ({ ...vraag(), ...(t.code ? { behoud: [t.code] } : {}) })} />
        ))}
      </div>
    </details>
  );
}
