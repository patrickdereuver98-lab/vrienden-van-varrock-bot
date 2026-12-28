"use client";

import { ArrowUp, Upload } from "lucide-react";
import { useMemo, useState } from "react";

import { ActieFormulier, Knop, useWegWaarschuwing } from "@/components/ActieFormulier";
import { DiscordTekst } from "@/components/DiscordTekst";
import { EmojiTekstveld, laadEmojis } from "@/components/EmojiKiezer";
import { Keuzelijst } from "@/components/Keuzelijst";
import { importeerVoorbeelden } from "@/lib/acties-eventbericht";
import { AI_SOORTEN, EVENT_TYPES, TYPE_LABEL, type AiVoorbeeld } from "@/lib/domein/ai";
import { berichtSleutel, MAX_IMPORT, raadSoort, raadType, splitsBerichten } from "@/lib/domein/ai-import";
import { shortcodeTabel, zetEmojisOm } from "@/lib/domein/emoji";

type Rij = { sleutel: string; tekst: string; kop: string; soort: string; event_type: string; aan: boolean };

const SOORTEN = AI_SOORTEN.filter((s) => !s.herkenning);
const MAX_TEKENS = 1900;

/** Een stapel oude aankondigingen plakken, nakijken en in één keer als voorbeeld bewaren. */
export function AiImport({ voorbeelden, serverEmojis }: { voorbeelden: AiVoorbeeld[]; serverEmojis: string[] }) {
  const [ruw, setRuw] = useState("");
  const [rijen, setRijen] = useState<Rij[]>([]);
  const [onbekend, setOnbekend] = useState<string[]>([]);
  const [melding, setMelding] = useState<string | null>(null);
  const bestaand = useMemo(() => new Set(voorbeelden.map((v) => berichtSleutel(v.tekst))), [voorbeelden]);

  async function splits() {
    let tekst = ruw;
    let missend: string[] = [];
    try {
      ({ tekst, onbekend: missend } = zetEmojisOm(ruw, serverEmojis, shortcodeTabel(await laadEmojis())));
    } catch { /* zonder lijst: de server zet de emoji bij het bewaren alsnog om */ }
    const berichten = splitsBerichten(tekst);
    setOnbekend(missend);
    setMelding(berichten.length ? null : "Plak eerst je berichten in het vak.");
    setRijen(berichten.map((b) => ({ ...b, sleutel: crypto.randomUUID(), soort: raadSoort(b.tekst), event_type: raadType(b.tekst), aan: true })));
  }
  async function leesBestanden(bestanden: FileList | null) {
    const teksten = await Promise.all([...(bestanden ?? [])].map((b) => b.text()));
    if (teksten.length) setRuw((r) => [r.trim(), ...teksten].filter(Boolean).join("\n---\n"));
  }
  const pas = (sleutel: string, w: Partial<Rij>) => setRijen((r) => r.map((x) => (x.sleutel === sleutel ? { ...x, ...w } : x)));
  /** Ten onrechte gesplitst: plak dit bericht, met de weggehaalde kop, weer aan het vorige. */
  const voegSamen = (i: number) => setRijen((r) => r.flatMap((x, j) => (
    j === i - 1 ? [{ ...x, tekst: [x.tekst, r[i].kop, r[i].tekst].filter(Boolean).join("\n") }] : j === i ? [] : [x])));

  // Dubbel = staat al in de lijst, of eerder in deze stapel. Die gaan nooit mee.
  const eerste = new Map<string, string>();
  for (const r of rijen) if (!eerste.has(berichtSleutel(r.tekst))) eerste.set(berichtSleutel(r.tekst), r.sleutel);
  const opgeslagen = (r: Rij) => bestaand.has(berichtSleutel(r.tekst));
  const dubbel = (r: Rij) => opgeslagen(r) || eerste.get(berichtSleutel(r.tekst)) !== r.sleutel;
  const mee = rijen.filter((r) => r.aan && !dubbel(r));
  useWegWaarschuwing(rijen.length ? mee.length > 0 : ruw.trim() !== "");
  const teLang = mee.filter((r) => r.tekst.length > MAX_TEKENS).length;

  return (
    <div className="grid gap-4">
      <div>
        <label className="label" htmlFor="import-ruw">Al je berichten onder elkaar</label>
        <textarea id="import-ruw" rows={8} className="veld text-sm" value={ruw} onChange={(e) => setRuw(e.target.value)}
          placeholder={"Hoi Vrienden! De nieuwe Boss of the Week is…\n---\nHet is weer tijd voor een event…"} />
        <p className="mt-1 text-hulp text-tekst-3">
          Selecteer je berichten in Discord en plak ze hier. Naam en tijd boven elk bericht herkennen we als grens. Plak je
          losse teksten, zet dan een regel met --- ertussen.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="knop-primair" onClick={splits}>Berichten splitsen</button>
        <label className="knop-secundair cursor-pointer focus-within:ring-2 focus-within:ring-merk">
          <Upload aria-hidden className="size-4" /> Tekstbestand kiezen
          <input type="file" accept=".txt,.md,text/plain" multiple className="sr-only"
            onChange={(e) => { const el = e.target; void leesBestanden(el.files).then(() => { el.value = ""; }); }} />
        </label>
        {melding && <p role="alert" className="text-sm text-fout">{melding}</p>}
      </div>

      {rijen.length > 0 && (
        <ActieFormulier actie={importeerVoorbeelden} className="grid gap-4 border-t border-paneel-rand pt-4">
          <input type="hidden" name="berichten" value={JSON.stringify(mee.map(({ soort, event_type, tekst }) => ({ soort, event_type, tekst })))} />
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p role="status" className="text-sm text-tekst">
              <strong className="text-tekst">{rijen.length} {rijen.length === 1 ? "bericht" : "berichten"} gevonden</strong>, {mee.length} aangevinkt.
              Kijk na of ze goed gesplitst zijn.
            </p>
            <label className="text-sm text-tekst-2">Alles instellen op{" "}
              <Keuzelijst className="veld mt-1" value="" onChange={(e) => { const s = e.target.value; setRijen((r) => r.map((x) => ({ ...x, soort: s }))); }}>
                <option value="" disabled>Kies een soort…</option>
                {SOORTEN.map((s) => <option key={s.soort} value={s.soort}>{s.label}</option>)}
              </Keuzelijst>
            </label>
          </div>
          {onbekend.length > 0 && (
            <p className="text-sm text-let-op">
              Deze emoji kent de bot niet en blijven als tekst staan: {onbekend.slice(0, 12).join(" ")}{onbekend.length > 12 ? " …" : ""}
            </p>
          )}
          <ol className="flex max-h-[40rem] flex-col gap-3 overflow-y-auto pr-1">
            {rijen.map((r, i) => (
              <li key={r.sleutel} className={`rounded-xl border border-paneel-rand p-3 ${r.aan && !dubbel(r) ? "" : "opacity-60"}`}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <label className="flex min-h-11 items-center gap-2 text-sm font-medium text-tekst">
                    <input type="checkbox" checked={r.aan && !dubbel(r)} disabled={dubbel(r)} onChange={(e) => pas(r.sleutel, { aan: e.target.checked })}
                      className="size-4 accent-schild" />
                    Bericht {i + 1}
                  </label>
                  <Keuzelijst aria-label={`Soort van bericht ${i + 1}`} className="veld sm:w-auto" value={r.soort} onChange={(e) => pas(r.sleutel, { soort: e.target.value })}>
                    {SOORTEN.map((s) => <option key={s.soort} value={s.soort}>{s.label}</option>)}
                  </Keuzelijst>
                  <Keuzelijst aria-label={`Event van bericht ${i + 1}`} className="veld sm:w-auto" value={r.event_type} onChange={(e) => pas(r.sleutel, { event_type: e.target.value })}>
                    <option value="">Alle soorten events</option>
                    {EVENT_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                  </Keuzelijst>
                  {i > 0 && (
                    <button type="button" className="knop-ghost knop-klein" onClick={() => voegSamen(i)}>
                      <ArrowUp aria-hidden className="size-4" /> Hoort bij vorige
                    </button>
                  )}
                </div>
                {dubbel(r) && <p className="mb-2 text-sm text-let-op">{opgeslagen(r) ? "Staat al bij de voorbeelden" : "Staat twee keer in deze stapel"}, dus deze slaan we over.</p>}
                {r.kop && <p className="mb-1 text-hulp text-tekst-3">Weggehaald: {r.kop}</p>}
                <DiscordTekst tekst={r.tekst} />
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm text-tekst-2 hover:text-tekst">Tekst aanpassen</summary>
                  <div className="mt-2">
                    <EmojiTekstveld serverEmojis={serverEmojis} aria-label={`Tekst van bericht ${i + 1}`} rows={8} className="veld text-sm"
                      value={r.tekst} onChange={(e) => pas(r.sleutel, { tekst: e.target.value })} />
                  </div>
                </details>
                {r.tekst.length > MAX_TEKENS && <p className="mt-2 text-sm text-fout">{r.tekst.length} tekens, maximaal {MAX_TEKENS}. Kort de tekst in of vink het bericht uit.</p>}
              </li>
            ))}
          </ol>
          {mee.length > MAX_IMPORT && <p className="text-sm text-fout">Maximaal {MAX_IMPORT} berichten per keer. Vink er een paar uit.</p>}
          <div>
            <Knop uit={!mee.length || teLang > 0 || mee.length > MAX_IMPORT}>
              {mee.length === 1 ? "1 voorbeeld bewaren" : `${mee.length} voorbeelden bewaren`}
            </Knop>
          </div>
        </ActieFormulier>
      )}
    </div>
  );
}
