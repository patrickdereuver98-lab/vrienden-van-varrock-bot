"use client";

import { ArrowDown, ArrowUp, SmilePlus, X } from "lucide-react";
import { useId, useMemo, useState, type KeyboardEvent } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DatumTijdVeld } from "@/components/DatumTijdVeld";
import { DiscordTekst, Emoji } from "@/components/DiscordTekst";
import { EmojiKiezer, EmojiTekstveld } from "@/components/EmojiKiezer";
import { verstuurStemEvent } from "@/lib/acties-berichten";
import { Schrijfveld } from "@/components/Schrijfveld";
import { WikiZoeker } from "@/components/WikiZoeker";
import { KANALEN } from "@/lib/domein/instellingen";
import { GROEP, kiesEmoji, type Onderwerp } from "@/lib/domein/onderwerp";
import {
  bouwStemBericht, controleerOpties, emojiSleutel, MAX_STEMBERICHT, normaliseerEmoji, STANDAARD_TEKST,
  zoekServerEmoji, type StemOptie,
} from "@/lib/domein/stemevent";
import { isEmoji, KANAAL_KEUZES, MAX_REACTIES } from "@/lib/domein/templates";

type Keuze = StemOptie & { sleutel: string };

/** Enter in een los veld mag het hele formulier niet versturen. */
function geenEnter(e: KeyboardEvent<HTMLInputElement>, actie?: () => void) {
  if (e.key !== "Enter") return;
  e.preventDefault();
  actie?.();
}

/** Emojiveld met suggesties uit de eigen emoji van de server: typ bv. "winter". */
function EmojiVeld({ waarde, onChange, serverEmojis, label, id }: {
  waarde: string; onChange: (w: string) => void; serverEmojis: string[]; label: string; id?: string;
}) {
  const [open, setOpen] = useState(false);
  const suggesties = open ? zoekServerEmoji(waarde, serverEmojis) : [];
  const echt = normaliseerEmoji(waarde, serverEmojis);
  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        <EmojiKiezer serverEmojis={serverEmojis} onKies={onChange} label={`${label} kiezen`}
          className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-paneel-rand bg-paneel-hoog hover:border-merk">
          {isEmoji(echt) ? <Emoji tekst={echt} /> : <SmilePlus aria-hidden className="size-4 text-tekst-3" />}
        </EmojiKiezer>
        <input id={id} aria-label={label} className="veld min-w-0" value={waarde} placeholder="⚔️ of :naam:" autoComplete="off"
          onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={(e) => geenEnter(e)} />
      </div>
      {suggesties.length > 0 && (
        <ul className="absolute left-11 right-0 z-20 mt-1 max-h-56 overflow-auto rounded-lg border border-paneel-rand bg-paneel-hoog p-1 shadow-lg">
          {suggesties.map((s) => (
            <li key={s}>
              <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-tekst/5"
                onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(s); setOpen(false); }}>
                <Emoji tekst={s} /> {/:([A-Za-z0-9_]+):/.exec(s)?.[1]}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StemEventOpsteller({ catalogus, serverEmojis, beginWanneer = "" }: {
  catalogus: StemOptie[]; serverEmojis: string[]; beginWanneer?: string;
}) {
  const lijstId = useId();
  const [gekozen, setGekozen] = useState<Keuze[]>([]);
  const [velden, setVelden] = useState({ wanneer: beginWanneer, world: "", locatie: "", ...STANDAARD_TEKST });
  // Verzet je de tijd bij een andere soort, dan loopt "wanneer" mee.
  const [vorigeWanneer, setVorigeWanneer] = useState(beginWanneer);
  if (vorigeWanneer !== beginWanneer) {
    setVorigeWanneer(beginWanneer);
    setVelden((v) => ({ ...v, wanneer: beginWanneer }));
  }
  const groepen = useMemo(() => [...new Set(gekozen.map((o) => o.groep))], [gekozen]);

  // Wat er echt in het bericht komt: emoji omgezet naar de vorm die Discord kent.
  const definitief = gekozen.map((k) => ({ ...k, emoji: normaliseerEmoji(k.emoji, serverEmojis) }));
  const probleem = controleerOpties(definitief);
  const tekst = bouwStemBericht({ ...velden, opties: definitief });
  const dubbel = new Set(definitief.map((o) => emojiSleutel(o.emoji)).filter((s, i, a) => a.indexOf(s) !== i));

  function voegToe(o: Onderwerp) {
    setGekozen((g) => {
      if (g.length >= MAX_REACTIES || g.some((k) => k.naam.toLowerCase() === o.naam.toLowerCase())) return g;
      const emoji = kiesEmoji(o.naam, catalogus, serverEmojis, g.map((k) => k.emoji));
      return [...g, { groep: GROEP[o.soort], naam: o.naam, emoji, metric: o.metric, sleutel: crypto.randomUUID() }];
    });
  }
  const pas = (sleutel: string, wijziging: Partial<StemOptie>) =>
    setGekozen((g) => g.map((k) => (k.sleutel === sleutel ? { ...k, ...wijziging } : k)));
  const schuif = (i: number, richting: -1 | 1) => setGekozen((g) => {
    const j = i + richting;
    if (j < 0 || j >= g.length) return g;
    const kopie = [...g];
    [kopie[i], kopie[j]] = [kopie[j], kopie[i]];
    return kopie;
  });
  const zet = (veld: keyof typeof velden) => (w: string) => setVelden((v) => ({ ...v, [veld]: w }));

  return (
    <ActieFormulier actie={verstuurStemEvent}>
      <input type="hidden" name="opties" value={JSON.stringify(definitief.map((o) => ({ id: o.id, groep: o.groep, naam: o.naam, emoji: o.emoji, metric: o.metric ?? null })))} />
      <datalist id={lijstId}>{groepen.map((g) => <option key={g} value={g} />)}</datalist>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="flex min-w-0 flex-col gap-6">
          {/* 1. Kiezen */}
          <section aria-labelledby="stem-kies">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h3 id="stem-kies" className="font-semibold text-tekst">Kies de opties</h3>
              <span className="text-hulp text-tekst-3">{gekozen.length} / {MAX_REACTIES} gekozen</span>
            </div>
            <WikiZoeker label="Zoek een optie" onKies={voegToe} />
          </section>

          {/* 2. Volgorde, emoji en groepen */}
          {gekozen.length > 0 && (
            <section aria-labelledby="stem-volgorde">
              <h3 id="stem-volgorde" className="mb-2 font-semibold text-tekst">In het bericht</h3>
              <ul className="flex flex-col gap-2">
                {gekozen.map((k, i) => {
                  const fout = dubbel.has(emojiSleutel(normaliseerEmoji(k.emoji, serverEmojis))) || !isEmoji(normaliseerEmoji(k.emoji, serverEmojis));
                  return (
                    <li key={k.sleutel} className={`grid grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-2 rounded-lg border p-2 sm:grid-cols-[11rem_1fr_1fr_auto] ${fout ? "border-fout/60" : "border-paneel-rand"}`}>
                      <EmojiVeld label={`Emoji voor ${k.naam}`} waarde={k.emoji} serverEmojis={serverEmojis} onChange={(w) => pas(k.sleutel, { emoji: w })} />
                      <input aria-label={`Naam van optie ${i + 1}`} className="veld" maxLength={80} value={k.naam}
                        onChange={(e) => pas(k.sleutel, { naam: e.target.value })} onKeyDown={(e) => geenEnter(e)} />
                      <div className="col-span-2 flex gap-1 sm:contents">
                      <input aria-label={`Groep van ${k.naam}`} className="veld" maxLength={60} list={lijstId} value={k.groep}
                        onChange={(e) => pas(k.sleutel, { groep: e.target.value })} onKeyDown={(e) => geenEnter(e)} />
                      <div className="flex justify-end gap-1">
                        <button type="button" className="knop-ghost px-2.5" aria-label={`${k.naam} omhoog`} disabled={i === 0} onClick={() => schuif(i, -1)}><ArrowUp aria-hidden className="size-4" /></button>
                        <button type="button" className="knop-ghost px-2.5" aria-label={`${k.naam} omlaag`} disabled={i === gekozen.length - 1} onClick={() => schuif(i, 1)}><ArrowDown aria-hidden className="size-4" /></button>
                        <button type="button" className="knop-ghost px-2.5" aria-label={`${k.naam} weghalen`} onClick={() => setGekozen((g) => g.filter((x) => x.sleutel !== k.sleutel))}><X aria-hidden className="size-4" /></button>
                      </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-hulp text-tekst-3">Groepen komen in het bericht in de volgorde waarin hun eerste optie hier staat.</p>
            </section>
          )}

          {/* 3. Details */}
          <section aria-labelledby="stem-details" className="flex flex-col gap-3">
            <h3 id="stem-details" className="font-semibold text-tekst">Wanneer en waar</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <DatumTijdVeld id="wanneer" name="wanneer" label="Dag en tijd (NL-tijd)" value={velden.wanneer} onChange={zet("wanneer")} />
              <div>
                <label className="label" htmlFor="world">World</label>
                <input id="world" name="world" className="veld" maxLength={40} placeholder="bv. 330" value={velden.world}
                  onChange={(e) => zet("world")(e.target.value)} onKeyDown={(e) => geenEnter(e)} />
              </div>
              <div>
                <label className="label" htmlFor="locatie">Verzamelplek</label>
                <input id="locatie" name="locatie" className="veld" maxLength={120} placeholder="bv. Ferox Enclave" value={velden.locatie}
                  onChange={(e) => zet("locatie")(e.target.value)} onKeyDown={(e) => geenEnter(e)} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="extra">Aanvullende informatie (optioneel)</label>
              <EmojiTekstveld serverEmojis={serverEmojis} id="extra" name="extra" rows={2} maxLength={500} className="veld" value={velden.extra}
                onChange={(e) => zet("extra")(e.target.value)} placeholder="bv. Neem een stamina potion mee." />
            </div>
            <Schrijfveld id="intro" name="intro" label="Jouw tekst" serverEmojis={serverEmojis} rows={4} max={600}
              waarde={velden.intro} onWaarde={zet("intro")} hulp="Het hele bericht zie je in het voorbeeld; precies dat wordt geplaatst."
              stijl="Schrijf alleen een korte inleiding van 1 tot 3 zinnen, zonder aanhef, datum, opsomming van keuzes of afsluiting. Hooguit 500 tekens."
              vraag={() => ({
                soort_event: "Stemming over het volgende event", titel: "Stemming", wanneer: velden.wanneer,
                world: velden.world, locatie: velden.locatie,
                feiten: gekozen.length ? [`Keuzes (niet opsommen): ${gekozen.map((k) => k.naam).join(", ")}`] : [],
              })} />
            <details>
              <summary className="cursor-pointer text-sm text-tekst-2 hover:text-tekst">Aanhef en slot aanpassen</summary>
              <div className="mt-3 flex flex-col gap-3">
                <div>
                  <label className="label" htmlFor="aanhef">Aanhef</label>
                  <input id="aanhef" name="aanhef" className="veld font-mono" maxLength={200} value={velden.aanhef}
                    onChange={(e) => zet("aanhef")(e.target.value)} onKeyDown={(e) => geenEnter(e)} />
                </div>
                <div>
                  <label className="label" htmlFor="slot">Slot</label>
                  <EmojiTekstveld serverEmojis={serverEmojis} id="slot" name="slot" rows={3} maxLength={400} className="veld font-mono" value={velden.slot}
                    onChange={(e) => zet("slot")(e.target.value)} />
                </div>
              </div>
            </details>
          </section>

          {/* 4. Plaatsen */}
          <section aria-labelledby="stem-plaats" className="flex flex-col gap-3">
            <h3 id="stem-plaats" className="font-semibold text-tekst">Plaatsen</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="kanaal">Kanaal</label>
                <select id="kanaal" name="kanaal" className="veld" defaultValue="events">
                  {KANAAL_KEUZES.map((k) => <option key={k} value={k}>{KANALEN[k] ?? k}</option>)}
                </select>
              </div>
              <input type="hidden" name="bewaren" value="on" />
            </div>
            {probleem && gekozen.length > 0 && <p className="text-sm text-let-op">{probleem}</p>}
            <div><Knop uit={!!probleem || tekst.length > MAX_STEMBERICHT} bevestig={{
              vraag: "Stembericht plaatsen?", uitleg: "Het staat binnen 30 seconden in Discord, met de reacties eronder.",
              ja: "Plaatsen", nee: "Nog niet",
            }}>Plaatsen in Discord</Knop></div>
            <p className="text-hulp text-tekst-3">
              De bot zet onder het bericht één reactie per optie, in deze volgorde. Na afloop zet je met één klik de uitslag onder hetzelfde bericht.
            </p>
          </section>
        </div>

        <aside className="min-w-0 xl:sticky xl:top-32 xl:self-start">
          <div className="label">Voorbeeld</div>
          <DiscordTekst tekst={tekst} reacties={definitief.filter((o) => isEmoji(o.emoji)).map((o) => o.emoji)} />
          <p className={`mt-1 text-right text-hulp ${tekst.length > MAX_STEMBERICHT ? "text-fout" : "text-tekst-3"}`}>{tekst.length} / {MAX_STEMBERICHT}</p>
        </aside>
      </div>
    </ActieFormulier>
  );
}
