"use client";

import { SmilePlus, X } from "lucide-react";
import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DiscordTekst, Emoji } from "@/components/DiscordTekst";
import { EmojiKiezer } from "@/components/EmojiKiezer";
import { Keuzelijst } from "@/components/Keuzelijst";
import { LaterVersturen, useLater } from "@/components/LaterVersturen";
import { Schrijfveld } from "@/components/Schrijfveld";
import { WikiZoeker } from "@/components/WikiZoeker";
import { verstuurStemEvent } from "@/lib/acties-berichten";
import { KANALEN } from "@/lib/domein/instellingen";
import { GROEP, kiesEmoji, type Onderwerp } from "@/lib/domein/onderwerp";
import {
  bouwStemming, controleerOpties, MAX_STEMBERICHT, normaliseerEmoji, STEM_AANPASSEN, STEM_INTRO, stemVraag, type StemOptie,
} from "@/lib/domein/stemevent";
import { isEmoji, KANAAL_KEUZES, MAX_REACTIES } from "@/lib/domein/templates";

/** Een stemming is een poll: opties kiezen, tekst erbij, plaatsen. */
export function StemEventOpsteller({ catalogus, serverEmojis }: { catalogus: StemOptie[]; serverEmojis: string[] }) {
  const [gekozen, setGekozen] = useState<StemOptie[]>([]);
  const [intro, setIntro] = useState(STEM_INTRO);
  const [extra, setExtra] = useState("");
  const [schrijft, setSchrijft] = useState(false);
  const later = useLater();

  // Wat er echt in het bericht komt: emoji omgezet naar de vorm die Discord kent.
  const opties = gekozen.map((k) => ({ ...k, emoji: normaliseerEmoji(k.emoji, serverEmojis) }));
  const probleem = controleerOpties(opties);
  const tekst = bouwStemming(intro, opties);
  const teLang = tekst.length > MAX_STEMBERICHT;

  function voegToe(o: Onderwerp) {
    setGekozen((g) => {
      if (g.length >= MAX_REACTIES || g.some((k) => k.naam.toLowerCase() === o.naam.toLowerCase())) return g;
      const emoji = kiesEmoji(o.naam, catalogus, serverEmojis, g.map((k) => k.emoji));
      return [...g, { groep: GROEP[o.soort], naam: o.naam, emoji, metric: o.metric }];
    });
  }

  return (
    <ActieFormulier actie={verstuurStemEvent} bewaak className="flex flex-col gap-6">
      <input type="hidden" name="opties" value={JSON.stringify(opties)} />
      <section aria-label="Opties">
        <WikiZoeker label="Zoek een optie" onKies={voegToe} />
        {opties.length > 0 && (
          <ul className="mt-3 divide-y divide-paneel-rand rounded-lg border border-paneel-rand">
            {opties.map((o) => (
              <li key={o.naam} className="flex items-center gap-3 px-2 py-1.5">
                <EmojiKiezer serverEmojis={serverEmojis} label={`Emoji voor ${o.naam} kiezen`}
                  onKies={(emoji) => setGekozen((g) => g.map((k) => (k.naam === o.naam ? { ...k, emoji } : k)))}
                  className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-paneel-rand bg-paneel-hoog hover:border-merk">
                  {isEmoji(o.emoji) ? <Emoji tekst={o.emoji} /> : <SmilePlus aria-hidden className="size-4 text-tekst-3" />}
                </EmojiKiezer>
                <span className="min-w-0 flex-1 break-words text-tekst">{o.naam}</span>
                <button type="button" className="knop-ghost px-2.5" aria-label={`${o.naam} weghalen`}
                  onClick={() => setGekozen((g) => g.filter((k) => k.naam !== o.naam))}><X aria-hidden className="size-4" /></button>
              </li>
            ))}
          </ul>
        )}
        {probleem && opties.length > 0 && <p className="mt-2 text-sm text-let-op">{probleem}</p>}
      </section>

      <div>
        <label className="label" htmlFor="extra">Aanvullende informatie voor Gemini (optioneel)</label>
        <input id="extra" className="veld" maxLength={500} value={extra} onChange={(e) => setExtra(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} placeholder="bv. zondagavond, beginners welkom" />
      </div>
      <Schrijfveld id="intro" name="intro" label="Jouw tekst" required serverEmojis={serverEmojis} rows={4} max={1000}
        waarde={intro} onWaarde={setIntro} onBezig={setSchrijft} aanpassen={STEM_AANPASSEN}
        hulp="Gemini gebruikt de stemopties en je aanvullende informatie." vraag={() => stemVraag(extra, opties)} />

      <div>
        <div className="label">Voorbeeld</div>
        <DiscordTekst tekst={tekst} reacties={opties.filter((o) => isEmoji(o.emoji)).map((o) => o.emoji)} />
        {teLang && <p className="mt-1 text-sm text-fout">Het bericht is te lang: {tekst.length} van {MAX_STEMBERICHT} tekens.</p>}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 sm:max-w-xs">
          <label className="label" htmlFor="kanaal">Kanaal</label>
          <Keuzelijst id="kanaal" name="kanaal" className="veld" defaultValue="events">
            {KANAAL_KEUZES.map((k) => <option key={k} value={k}>{KANALEN[k] ?? k}</option>)}
          </Keuzelijst>
        </div>
        <Knop uit={schrijft || !!probleem || teLang} bevestig={later.open ? {
          vraag: `Stemming inplannen voor ${later.tekst ?? "dat moment"}?`,
          uitleg: "Tot die tijd kun je hem bij Berichten annuleren.", ja: "Inplannen", nee: "Nog niet",
        } : {
          vraag: "Stemming plaatsen?", uitleg: "Hij staat binnen 30 seconden in Discord, met de reacties eronder.",
          ja: "Plaatsen", nee: "Nog niet",
        }}>{later.knop("Plaatsen in Discord")}</Knop>
      </div>
      <LaterVersturen later={later} />
    </ActieFormulier>
  );
}
