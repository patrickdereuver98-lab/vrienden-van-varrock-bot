"use client";

import { ChevronRight } from "lucide-react";
import { useRef, useState } from "react";

import { ActieFormulier, Knop, useWegWaarschuwing } from "@/components/ActieFormulier";
import { DiscordTekst } from "@/components/DiscordTekst";
import { EmojiKiezer } from "@/components/EmojiKiezer";
import { Badge } from "@/components/ui";
import { slaTekstOp } from "@/lib/acties";
import { VOORBEELD, maxLengte, onbekendePlaceholders, vulIn, type TekstDefinitie } from "@/lib/domein/teksten";

export function TekstEditor({ definitie, huidig, aangepast, info, serverEmojis, open = false }: {
  definitie: TekstDefinitie; huidig: string; aangepast: boolean; info: string; serverEmojis: string[]; open?: boolean;
}) {
  const [inhoud, setInhoud] = useState(huidig);
  // Na opslaan of terugzetten komt er een nieuwe tekst van de server: neem die over.
  const [vorige, setVorige] = useState(huidig);
  if (huidig !== vorige) {
    setVorige(huidig);
    setInhoud(huidig);
  }
  useWegWaarschuwing(inhoud !== huidig);
  const limiet = maxLengte(definitie.key);
  const onbekend = onbekendePlaceholders(definitie.key, inhoud);
  const veld = useRef<HTMLTextAreaElement>(null);

  /** Placeholder of emoji invoegen waar de cursor staat (of de selectie vervangen), en de cursor erachter zetten. */
  const voegIn = (stuk: string) => {
    const el = veld.current;
    const van = el?.selectionStart ?? inhoud.length;
    const tot = el?.selectionEnd ?? inhoud.length;
    setInhoud(inhoud.slice(0, van) + stuk + inhoud.slice(tot));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(van + stuk.length, van + stuk.length);
    });
  };

  return (
    <details open={open} className="group min-w-0 overflow-hidden rounded-lg border border-paneel-rand bg-paneel">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-4 shrink-0 text-tekst-3 transition group-open:rotate-90" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-tekst">{definitie.titel}</span>
          <span className="block truncate text-hulp text-tekst-3 group-open:hidden">{vulIn(huidig, VOORBEELD, limiet).replace(/\*\*|`|---/g, "").replace(/\s+/g, " ")}</span>
        </span>
        {aangepast ? <Badge soort="info">aangepast</Badge> : <span className="text-hulp text-tekst-3">standaard</span>}
      </summary>
      <div className="border-t border-paneel-rand px-5 pb-5 pt-4">
      <p className="mb-1 text-hulp text-tekst-3">{info}</p>
      <p className="mb-3 text-sm text-tekst-2">{definitie.uitleg}</p>
      {definitie.placeholders.length > 0 && (
        <p className="mb-3 flex flex-wrap gap-1 text-hulp text-tekst-2 max-sm:items-center max-sm:gap-2">
          Invullen:
          {definitie.placeholders.map((p) => (
            <button key={p} type="button" onClick={() => voegIn(`{${p}}`)}
              className="rounded bg-tekst/5 px-1.5 font-mono text-merk hover:bg-tekst/5 max-sm:min-h-10 max-sm:min-w-10 max-sm:px-2.5">{`{${p}}`}</button>
          ))}
        </p>
      )}
      <ActieFormulier actie={slaTekstOp}>
        <input type="hidden" name="key" value={definitie.key} />
        <textarea ref={veld} name="inhoud" value={inhoud} onChange={(e) => setInhoud(e.target.value)} maxLength={limiet} rows={8}
          className="veld font-mono" aria-label={definitie.titel} />
        <div className="mt-1 flex items-center justify-between gap-2 text-hulp">
          <EmojiKiezer serverEmojis={serverEmojis} onKies={voegIn} />
          <span className={inhoud.length > limiet ? "text-fout" : "text-tekst-3"}>{inhoud.length} / {limiet}</span>
        </div>
        {onbekend.length > 0 && (
          <p className="mt-2 text-sm text-let-op">
            Deze placeholders kent de bot niet en blijven letterlijk staan: {onbekend.map((p) => `{${p}}`).join(", ")}
          </p>
        )}
        <details className="mt-3 text-sm" open={definitie.groep === "bericht"}>
          <summary className="cursor-pointer text-tekst-2 hover:text-tekst">
            {definitie.groep === "bericht" ? "Zo ziet het eruit in Discord" : "Voorbeeld"}
          </summary>
          {definitie.groep === "bericht" ? (
            <div className="mt-2"><DiscordTekst tekst={vulIn(inhoud, VOORBEELD, limiet)} /></div>
          ) : (
            <p className="mt-2 whitespace-pre-wrap rounded-lg bg-achtergrond p-3 text-tekst">
              {vulIn(inhoud, VOORBEELD, limiet)}
            </p>
          )}
        </details>
        <div className="mt-4 flex gap-2">
          <Knop>Opslaan</Knop>
          <Knop variant="secundair" naam="herstel" waarde="1" uit={!aangepast} bevestig={{
            vraag: "Standaardtekst terugzetten?", uitleg: "Je eigen tekst gaat weg. In het logboek kun je hem nog teruglezen.", ja: "Terugzetten",
          }}>Standaardtekst terugzetten</Knop>
        </div>
      </ActieFormulier>
      </div>
    </details>
  );
}
