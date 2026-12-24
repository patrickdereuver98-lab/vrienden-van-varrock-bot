"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Keuzelijst } from "@/components/Keuzelijst";
import { bulkLeden } from "@/lib/acties-leden";

/** Balk onder de filters: wat er met de aangevinkte leden gebeurt. */
export function BulkLeden({ ids, totaal, onAlles, onGeen }: { ids: string[]; totaal: number; onAlles: () => void; onGeen: () => void }) {
  const [wat, setWat] = useState("");
  return (
    <div className="mb-4 rounded-xl border border-paneel-rand bg-paneel p-4">
      <p className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium" aria-live="polite">{ids.length} aangevinkt</span>
        {ids.length < totaal && <button type="button" onClick={onAlles} className="text-merk hover:underline">Alle {totaal} aanvinken</button>}
        {ids.length > 0 && <button type="button" onClick={onGeen} className="text-merk hover:underline">Niets aanvinken</button>}
      </p>
      <ActieFormulier actie={bulkLeden} className="space-y-3">
        {ids.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
        <div className="flex flex-wrap items-center gap-3">
          <Keuzelijst name="wat" aria-label="Wat aanpassen" value={wat} onChange={(e) => setWat(e.target.value)} required className="veld w-auto">
            <option value="">Kies wat je wilt doen</option>
            <option value="dm">DM sturen via de bot</option>
            <option value="niveau:auto">Bingoniveau: automatisch</option>
            <option value="niveau:beginner">Bingoniveau: beginner</option>
            <option value="niveau:midgame">Bingoniveau: midgame</option>
            <option value="niveau:endgame">Bingoniveau: endgame</option>
            <option value="vast">Rank vastzetten</option>
            <option value="los">Rank vrijgeven</option>
          </Keuzelijst>
          <Knop variant="primair" uit={!ids.length || !wat || (wat === "dm" && ids.length > 50)}
            bevestig={{ vraag: `${wat === "dm" ? "DM sturen naar" : "Aanpassen bij"} ${ids.length} ${ids.length === 1 ? "lid" : "leden"}?`, ja: "Ja, doen", nee: "Nog niet" }}>
            Uitvoeren
          </Knop>
        </div>
        {wat === "dm" && (
          <div>
            <textarea name="dm" aria-label="Bericht" rows={4} maxLength={1800} required className="veld text-sm" placeholder="Hoi {naam}, …" />
            <p className="mt-1 text-hulp text-tekst-3">{"{naam}"} wordt de naam van elk lid. Hooguit 50 tegelijk.</p>
            {ids.length > 50 && <p className="mt-1 text-hulp text-let-op">Vink er minder aan, bijvoorbeeld met een filter.</p>}
          </div>
        )}
      </ActieFormulier>
    </div>
  );
}
