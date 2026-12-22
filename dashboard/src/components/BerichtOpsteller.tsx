"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DiscordTekst } from "@/components/DiscordTekst";
import { verstuurBericht } from "@/lib/acties-berichten";
import { KANALEN } from "@/lib/domein/instellingen";
import { KANAAL_KEUZES, variabelen, vulIn, type Template } from "@/lib/domein/templates";

export function BerichtOpsteller({ template }: { template: Template }) {
  const vars = variabelen(template.inhoud);
  const [waarden, setWaarden] = useState<Record<string, string>>({});
  const [kanaal, setKanaal] = useState("events");
  const tekst = vulIn(template.inhoud, waarden);

  return (
    <ActieFormulier actie={verstuurBericht}>
      <input type="hidden" name="template_id" value={template.id} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          {vars.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {vars.map((v) => (
                <div key={v} className={v.length > 20 ? "sm:col-span-2" : undefined}>
                  <label className="label" htmlFor={`var-${v}`}>{v}</label>
                  <input id={`var-${v}`} name={`var:${v}`} className="veld" required maxLength={200}
                    value={waarden[v] ?? ""} onChange={(e) => setWaarden((w) => ({ ...w, [v]: e.target.value }))} />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-tekst-2">Dit template heeft geen invulvelden.</p>
          )}
          <div>
            <label className="label" htmlFor="kanaal">Kanaal</label>
            <select id="kanaal" name="kanaal" className="veld" value={kanaal} onChange={(e) => setKanaal(e.target.value)}>
              {KANAAL_KEUZES.map((k) => <option key={k} value={k}>{KANALEN[k] ?? k}</option>)}
            </select>
          </div>
          <p className="text-sm text-tekst-2">
            {template.reacties.length
              ? `De bot zet ${template.reacties.length} reactie(s) onder het bericht, in deze volgorde.`
              : "Er komen geen reacties onder dit bericht."}
          </p>
          <div><Knop bevestig={{
            vraag: `Plaatsen in ${KANALEN[kanaal] ?? kanaal}?`, uitleg: "Het bericht staat binnen 30 seconden in Discord.",
            ja: "Plaatsen", nee: "Nog niet",
          }}>Plaatsen in Discord</Knop></div>
        </div>
        <div>
          <div className="label">Voorbeeld</div>
          <DiscordTekst tekst={tekst} reacties={template.reacties} />
          <p className="mt-1 text-right text-hulp text-tekst-3">{tekst.length} / 2000</p>
        </div>
      </div>
    </ActieFormulier>
  );
}
