"use client";

import { Sparkles, X } from "lucide-react";
import { useId, useMemo, useState, type KeyboardEvent } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DatumTijdVeld } from "@/components/DatumTijdVeld";
import { Emoji } from "@/components/DiscordTekst";
import { EmojiKiezer } from "@/components/EmojiKiezer";
import { maakBericht } from "@/lib/acties-concept";
import { EVENT_SOORTEN, metEigenEmoji, type BerichtInvoer } from "@/lib/domein/bericht";
import type { StemOptie } from "@/lib/domein/stemevent";
import { MAX_REACTIES } from "@/lib/domein/templates";
import { bevatAlles, normaliseer } from "@/lib/domein/zoek";

const geenEnter = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") e.preventDefault(); };
const PIL = "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition";
const kleur = (aan: boolean) => (aan ? "border-merk bg-goud-zacht text-merk" : "border-paneel-rand text-tekst hover:border-merk/40 hover:text-tekst");

/** Vul in wat je wilt; Gemini schrijft er een bericht of poll van. Er gaat nog niets naar Discord. */
export function BerichtMaker({ begin, catalogus, serverEmojis }: {
  begin: BerichtInvoer; catalogus: StemOptie[]; serverEmojis: string[];
}) {
  const id = useId();
  const [soort, setSoort] = useState(begin.soort_event);
  const [gekozen, setGekozen] = useState<StemOptie[]>(begin.opties);
  const [stemmen, setStemmen] = useState(begin.stemmen);
  const [zoek, setZoek] = useState("");

  const heeft = (naam: string) => gekozen.some((g) => normaliseer(g.naam) === normaliseer(naam));
  const woorden = normaliseer(zoek).split(" ").filter(Boolean);
  const treffers = useMemo(() => (woorden.length ? catalogus.filter((o) => bevatAlles(woorden, [o.naam, o.groep, o.metric ?? ""])).slice(0, 24) : catalogus.slice(0, 12)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- woorden volgt uit zoek
    [zoek, catalogus]);
  const wissel = (o: StemOptie) => setGekozen((g) => (heeft(o.naam) ? g.filter((x) => normaliseer(x.naam) !== normaliseer(o.naam))
    : g.length >= MAX_REACTIES ? g : [...g, { groep: o.groep, naam: o.naam, emoji: o.emoji, metric: o.metric ?? null }]));
  const metEmoji = metEigenEmoji(gekozen, serverEmojis);

  return (
    <ActieFormulier actie={maakBericht} className="flex flex-col gap-5">
      <input type="hidden" name="opties" value={JSON.stringify(stemmen ? metEmoji : gekozen)} />
      <div>
        <label className="label" htmlFor={`${id}-soort`}>Wat voor event of bericht?</label>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {EVENT_SOORTEN.map((s) => (
            <button key={s} type="button" aria-pressed={soort === s} onClick={() => setSoort(s)} className={`${PIL} ${kleur(soort === s)}`}>{s}</button>
          ))}
        </div>
        <input id={`${id}-soort`} name="soort_event" className="veld" maxLength={60} value={soort} onChange={(e) => setSoort(e.target.value)}
          onKeyDown={geenEnter} placeholder="Kies hierboven of typ zelf iets" autoComplete="off" />
      </div>

      <div>
        <label className="label" htmlFor={`${id}-titel`}>Naam (optioneel)</label>
        <input id={`${id}-titel`} name="titel" className="veld" maxLength={90} defaultValue={begin.titel} onKeyDown={geenEnter} placeholder="bv. Kerst-bossavond" />
      </div>

      <div>
        <label className="label" htmlFor={`${id}-zoek`}>Welke bosses, skills of activiteiten?</label>
        {gekozen.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Gekozen">
            {metEmoji.map((o, i) => (
              <li key={o.naam} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-merk bg-goud-zacht pl-2 pr-1 text-sm text-merk">
                {stemmen && (
                  <EmojiKiezer serverEmojis={serverEmojis} label={`Emoji voor ${o.naam} kiezen`} className="flex size-7 items-center justify-center rounded-full hover:bg-tekst/5"
                    onKies={(e) => setGekozen((g) => g.map((x, j) => (j === i ? { ...x, emoji: e } : x)))}>
                    <Emoji tekst={o.emoji} />
                  </EmojiKiezer>
                )}
                {o.naam}
                <button type="button" aria-label={`${o.naam} weghalen`} onClick={() => wissel(o)} className="flex size-7 items-center justify-center rounded-full hover:bg-tekst/5">
                  <X aria-hidden className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <input id={`${id}-zoek`} type="search" name="zoek-onderwerp" className="veld mb-2" value={zoek} onChange={(e) => setZoek(e.target.value)}
          onKeyDown={geenEnter} placeholder="Zoek, bv. zulrah, fishing of castle wars" autoComplete="off" />
        <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
          {treffers.filter((o) => !heeft(o.naam)).map((o) => (
            <button key={`${o.groep}-${o.naam}`} type="button" onClick={() => wissel(o)} disabled={gekozen.length >= MAX_REACTIES} className={`${PIL} ${kleur(false)} disabled:opacity-40`}>
              {o.emoji && <Emoji tekst={o.emoji} />} {o.naam}
            </button>
          ))}
          {zoek.trim() && !heeft(zoek) && !catalogus.some((o) => normaliseer(o.naam) === normaliseer(zoek)) && (
            <button type="button" className={`${PIL} border-dashed ${kleur(false)}`} disabled={gekozen.length >= MAX_REACTIES}
              onClick={() => { wissel({ groep: "Overig", naam: zoek.trim().slice(0, 80), emoji: "", metric: null }); setZoek(""); }}>
              + “{zoek.trim()}” toevoegen
            </button>
          )}
        </div>
      </div>

      <fieldset>
        <legend className="label">Moeten leden kunnen stemmen?</legend>
        <div className="flex gap-2">
          {[["ja", "Ja, maak een poll"], ["nee", "Nee, gewoon een bericht"]].map(([w, label]) => (
            <label key={w} className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg border px-3 text-center text-sm focus-within:ring-2 focus-within:ring-merk ${kleur(stemmen === (w === "ja"))}`}>
              <input type="radio" name="stemmen" value={w} checked={stemmen === (w === "ja")} onChange={() => setStemmen(w === "ja")} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
        {stemmen && <p className="mt-1 text-hulp text-tekst-3">De bot zet per keuze een reactie onder het bericht. Klik op een emoji hierboven om een andere te kiezen.</p>}
      </fieldset>

      {/* Ingeklapt: meestal zijn soort en onderwerp genoeg. Open als er al iets is ingevuld. */}
      <details open={[begin.wanneer, begin.einde, begin.world, begin.locatie, begin.prijzen, begin.wens].some(Boolean) || undefined}
        className="rounded-lg border border-paneel-rand px-3 py-1">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Meer details: datum, world, plek, prijzen en wensen</summary>
        <div className="flex flex-col gap-5 pb-3 pt-2">
      <div className="grid gap-3 sm:grid-cols-2">
        <DatumTijdVeld id={`${id}-wanneer`} name="wanneer" label="Start (optioneel)" defaultValue={begin.wanneer} />
        <DatumTijdVeld id={`${id}-einde`} name="einde" label="Einde (optioneel)" defaultValue={begin.einde} />
        <div>
          <label className="label" htmlFor={`${id}-world`}>World (optioneel)</label>
          <input id={`${id}-world`} name="world" className="veld" maxLength={40} defaultValue={begin.world} onKeyDown={geenEnter} placeholder="bv. 330" />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-locatie`}>Verzamelplek (optioneel)</label>
          <input id={`${id}-locatie`} name="locatie" className="veld" maxLength={120} defaultValue={begin.locatie} onKeyDown={geenEnter} placeholder="bv. Ferox Enclave" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`${id}-prijzen`}>Prijzen (optioneel)</label>
        <input id={`${id}-prijzen`} name="prijzen" className="veld" maxLength={600} defaultValue={begin.prijzen} onKeyDown={geenEnter} placeholder="bv. 10M, 5M en 2M" />
      </div>
      <div>
        <label className="label" htmlFor={`${id}-wens`}>Wat wil je er verder in hebben? (optioneel)</label>
        <textarea id={`${id}-wens`} name="wens" rows={3} maxLength={600} className="veld" defaultValue={begin.wens}
          placeholder="bv. grappig van toon, neem een stamina potion mee, beginners zijn welkom" />
      </div>
        </div>
      </details>
      <div>
        <Knop><Sparkles aria-hidden className="size-4" /> Laat Gemini schrijven</Knop>
        <p className="mt-2 text-hulp text-tekst-3">Er gaat nog niets naar Discord. Je krijgt eerst een concept dat je kunt aanpassen.</p>
      </div>
    </ActieFormulier>
  );
}
