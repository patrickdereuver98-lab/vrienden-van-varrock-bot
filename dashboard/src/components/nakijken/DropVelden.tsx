import { CircleAlert, CircleCheck, CircleX } from "lucide-react";

import { Toelichting } from "./BingoVelden";
import { itemsTekst, type Controle, type DropInzending } from "@/lib/domein/drop";

const CONTROLE_ICOON = {
  goed: <CircleCheck aria-label="klopt" className="size-4 shrink-0 text-goed" />,
  twijfel: <CircleAlert aria-label="twijfel" className="size-4 shrink-0 text-let-op" />,
  fout: <CircleX aria-label="klopt niet" className="size-4 shrink-0 text-fout" />,
};

export function Controles({ controles }: { controles: Controle[] | null }) {
  if (!controles?.length) return null;
  return (
    <ul className="space-y-1 text-sm">
      {controles.map((c, i) => (
        <li key={i} className="flex gap-2 text-tekst-2">{CONTROLE_ICOON[c.uitkomst] ?? null}<span>{c.tekst}</span></li>
      ))}
    </ul>
  );
}

/** De keuzes bij een drop-screenshot; hoort in een formulier met de actie `beoordeelDrop`. */
export function DropVelden({ inz }: { inz: DropInzending }) {
  const ai = inz.ai;
  const items = inz.items?.length ? inz.items : ai?.items ?? [];
  return (
    <>
      <input type="hidden" name="id" value={inz.id} />
      <input type="hidden" name="event_id" value={inz.event_id} />
      <Controles controles={inz.controles} />
      {ai && (
        <p className="text-hulp text-tekst-3">
          Gelezen: RSN {ai.rsn || "?"} · {ai.datum || "geen datum"} {ai.tijd || ""} · wachtwoord “{ai.wachtwoord || "?"}”
        </p>
      )}
      <div>
        <label className="label" htmlFor="rsn">RSN</label>
        <input id="rsn" name="rsn" maxLength={40} defaultValue={inz.rsn ?? ai?.rsn ?? ""} className="veld" />
      </div>
      <div>
        <label className="label" htmlFor="items">Items (één per regel, bv. 2x Dharok&apos;s helm)</label>
        <textarea id="items" name="items" rows={3} defaultValue={itemsTekst(items)} className="veld text-sm" />
      </div>
      <Toelichting reden="Reden bij afkeuren (komt onder de screenshot)" />
    </>
  );
}
