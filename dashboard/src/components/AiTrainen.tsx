import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { AiImport } from "@/components/AiImport";
import { EmojiTekstveld } from "@/components/EmojiKiezer";
import { DiscordTekst } from "@/components/DiscordTekst";
import { Keuzelijst } from "@/components/Keuzelijst";
import { Badge, Kaart, LegeStaat } from "@/components/ui";
import { voegVoorbeeldToe, wijzigVoorbeeld } from "@/lib/acties-eventbericht";
import { AI_SOORTEN, BRON_LABEL, EVENT_TYPES, isHerkenning, soortLabel, TYPE_LABEL, type AiVoorbeeld } from "@/lib/domein/ai";
import { toonTijd } from "@/lib/domein/tijd";

/** Tabblad "AI trainen": eigen voorbeelden en lessen die als voorbeeld in de opdracht aan Gemini gaan. */
export function AiTrainen({ voorbeelden, serverEmojis }: { voorbeelden: AiVoorbeeld[]; serverEmojis: string[] }) {
  const aan = voorbeelden.filter((v) => v.actief && !isHerkenning(v.soort)).length;
  return (
    <div className="grid gap-6">
    <Kaart titel="Veel berichten in één keer toevoegen"
      uitleg="Heb je oude aankondigingen? Plak ze allemaal tegelijk. Je ziet ze eerst los onder elkaar voordat er iets wordt bewaard.">
      <AiImport voorbeelden={voorbeelden} serverEmojis={serverEmojis} />
    </Kaart>
    <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <Kaart titel="Eén voorbeeld of les toevoegen"
        uitleg="Berichten: plak een bericht zoals jullie het zelf zouden schrijven. Screenshots: schrijf op wat wel of niet goed is.">
        <ActieFormulier actie={voegVoorbeeldToe} className="grid gap-3">
          <div>
            <label className="label" htmlFor="ai-soort">Waarvoor</label>
            <Keuzelijst id="ai-soort" name="soort" className="veld" defaultValue="aankondiging">
              <optgroup label="Berichten schrijven">
                {AI_SOORTEN.filter((s) => !s.herkenning).map((s) => <option key={s.soort} value={s.soort}>{s.label}</option>)}
              </optgroup>
              <optgroup label="Screenshots herkennen">
                {AI_SOORTEN.filter((s) => s.herkenning).map((s) => <option key={s.soort} value={s.soort}>{s.label}</option>)}
              </optgroup>
            </Keuzelijst>
          </div>
          <div>
            <label className="label" htmlFor="ai-type">Soort event</label>
            <Keuzelijst id="ai-type" name="event_type" className="veld" defaultValue="">
              <option value="">Alle soorten</option>
              {EVENT_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
            </Keuzelijst>
          </div>
          <div>
            <label className="label" htmlFor="ai-situatie">Situatie of wens (optioneel)</label>
            <input id="ai-situatie" name="situatie" maxLength={500} className="veld"
              placeholder="bv. laatste dag, grappig / mobiele screenshot zonder overlay" />
          </div>
          <div>
            <label className="label" htmlFor="ai-tekst">Voorbeeldbericht of les</label>
            <EmojiTekstveld serverEmojis={serverEmojis} id="ai-tekst" name="tekst" rows={6} maxLength={1900} className="veld text-sm" />
          </div>
          <fieldset>
            <legend className="label">Alleen bij screenshots: is dit goed?</legend>
            <div className="flex flex-wrap gap-4 text-sm text-tekst">
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="oordeel" value="goed" className="accent-schild" /> Wél goed</label>
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="oordeel" value="fout" className="accent-schild" /> Níet goed</label>
            </div>
          </fieldset>
          <div><Knop>Toevoegen</Knop></div>
        </ActieFormulier>
      </Kaart>

      <div className="flex min-w-0 flex-col gap-3">
        {aan > 0 && <p className="text-sm text-tekst-2">{aan} {aan === 1 ? "berichtvoorbeeld staat" : "berichtvoorbeelden staan"} aan.</p>}
        {voorbeelden.length ? voorbeelden.map((v) => (
          <div key={v.id} className={`rounded-xl border border-paneel-rand bg-paneel p-4 ${v.actief ? "" : "opacity-60"}`}>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium text-tekst">{soortLabel(v.soort)}</span>
              {v.event_type && <Badge>{v.event_type}</Badge>}
              {isHerkenning(v.soort) && v.oordeel && <Badge soort={v.oordeel === "goed" ? "goed" : "fout"}>{v.oordeel === "goed" ? "wél goed" : "níet goed"}</Badge>}
              {!v.actief && <Badge>uit</Badge>}
              <span className="text-hulp text-tekst-3">{BRON_LABEL[v.bron]} · {v.door ?? "onbekend"} · {toonTijd(v.created_at, "kort")}</span>
            </div>
            {v.situatie && <p className="mb-1 text-hulp text-tekst-3">Situatie: {v.situatie}</p>}
            {v.tekst.length > 200 ? (
              <details>
                <summary className="cursor-pointer text-sm text-tekst-2 hover:text-tekst">
                  {v.tekst.replace(/<a?(:\w+:)\d+>/g, "$1").replace(/\s+/g, " ").slice(0, 140)}…
                </summary>
                <div className="mt-2"><DiscordTekst tekst={v.tekst} /></div>
              </details>
            ) : <DiscordTekst tekst={v.tekst} />}
            <ActieFormulier actie={wijzigVoorbeeld} stil className="mt-3 flex flex-wrap gap-2">
              <input type="hidden" name="id" value={v.id} />
              <Knop variant="secundair" klein naam="actie" waarde={v.actief ? "uit" : "aan"}>{v.actief ? "Uitzetten" : "Aanzetten"}</Knop>
              <Knop variant="gevaar" klein naam="actie" waarde="verwijder"
                bevestig={{ vraag: "Voorbeeld verwijderen?", uitleg: "De AI gebruikt het daarna niet meer. Uitzetten kan ook.", ja: "Verwijderen", nee: "Laten staan" }}>
                Verwijderen
              </Knop>
            </ActieFormulier>
          </div>
        )) : (
          <LegeStaat>Nog geen voorbeelden. Voeg er links een toe, of pas een AI-concept bij een event aan: die aanpassing wordt vanzelf een voorbeeld.</LegeStaat>
        )}
      </div>
    </div>
    </div>
  );
}
