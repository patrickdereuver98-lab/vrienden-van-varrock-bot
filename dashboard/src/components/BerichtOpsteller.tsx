"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DiscordTekst } from "@/components/DiscordTekst";
import { useMenu } from "@/components/MenuContext";
import { Schrijfveld } from "@/components/Schrijfveld";
import { SnelLink } from "@/components/SnelLink";
import type { ActieResultaat } from "@/lib/actie-hulp";
import { verstuurBericht } from "@/lib/acties-berichten";
import { maxBericht } from "@/lib/domein/bericht";
import { KANALEN } from "@/lib/domein/instellingen";
import { KANAAL_KEUZES } from "@/lib/domein/templates";
import type { VeldBasis } from "@/lib/domein/veldtekst";

const UITWERKEN = "Werk deze tekst uit tot een bericht: het kunnen steekwoorden zijn of een klad. Houd alle feiten erin en verzin niets.";

/** Een bericht plaatsen: kanaal, tekst (zelf of via Gemini) en versturen. */
export function BerichtOpsteller({ basis, serverEmojis }: {
  /** Wat Gemini al weet, bv. vanuit een event. */
  basis: VeldBasis; serverEmojis: string[];
}) {
  const { eigenaar } = useMenu();
  const [kanaal, setKanaal] = useState("events");
  const [tekst, setTekst] = useState("");
  const [vanGemini, setVanGemini] = useState("");
  const [schrijft, setSchrijft] = useState(false);

  async function verstuur(vorige: ActieResultaat, fd: FormData) {
    const verstuurd = String(fd.get("tekst") ?? "").replace(/\r\n/g, "\n");
    const uit = await verstuurBericht(vorige, fd);
    // Wat je tijdens het versturen al typte, blijft staan.
    if (uit?.ok) { setTekst((t) => (t === verstuurd ? "" : t)); setVanGemini(""); }
    return uit;
  }

  return (
    <ActieFormulier actie={verstuur} className="flex flex-col gap-4" bewaak>
      <div className="sm:max-w-xs">
        <label className="label" htmlFor="bericht-kanaal">Kanaal</label>
        <select id="bericht-kanaal" name="kanaal" className="veld" value={kanaal} onChange={(e) => setKanaal(e.target.value)}>
          {KANAAL_KEUZES.map((k) => <option key={k} value={k}>{KANALEN[k] ?? k}</option>)}
        </select>
      </div>
      <Schrijfveld id="bericht-tekst" name="tekst" label="Bericht" serverEmojis={serverEmojis} rows={10} max={maxBericht(false)} required onBezig={setSchrijft}
        placeholder="Typ je bericht, of een paar steekwoorden en laat Gemini het uitschrijven" waarde={tekst} onWaarde={setTekst}
        vraag={basis} opdracht={UITWERKEN} leegMag={!!basis.titel} onGeschreven={setVanGemini} />
      <input type="hidden" name="ai_tekst" value={vanGemini} />
      {tekst.trim() && <DiscordTekst tekst={tekst} />}
      {eigenaar && vanGemini && (
        <label className="flex min-h-11 items-center gap-2 text-sm text-tekst">
          <input type="checkbox" name="leren" value="ja" defaultChecked className="size-4 accent-schild" />
          Leer de AI van mijn aanpassing
        </label>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Knop uit={!tekst.trim() || schrijft} bevestig={{
          vraag: `Versturen naar ${KANALEN[kanaal] ?? kanaal}?`, uitleg: "Het bericht staat binnen 30 seconden in Discord.",
          ja: "Versturen", nee: "Nog niet",
        }}>Versturen</Knop>
        <p className="text-sm text-tekst-2">
          Moeten leden kunnen stemmen? <SnelLink href="/events/nieuw?soort=STEM" className="font-semibold text-merk underline">Maak een stemming</SnelLink>.
        </p>
      </div>
    </ActieFormulier>
  );
}
