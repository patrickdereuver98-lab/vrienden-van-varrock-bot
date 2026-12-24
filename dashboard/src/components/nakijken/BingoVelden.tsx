"use client";

import { Keuzelijst } from "@/components/Keuzelijst";
import { useMenu } from "@/components/MenuContext";
import { eisOmschrijving, itemsVan, type BingoTeam, type BingoVakje, type Inzending } from "@/lib/domein/bingo";

/** Voorselectie in "Tegel en item": wat de AI vond, of de hele tegel als die maar één item vraagt. */
function standaardKeuze(inz: Inzending, vakjes: BingoVakje[]): string {
  const vakje = vakjes.find((v) => v.id === inz.vakje_id);
  if (!vakje) return "";
  const eenvoudig = itemsVan(vakje).length === 1 && !eisOmschrijving(vakje);
  // Meer items en de bot weet niet welk: niets voorselecteren, anders is de hele tegel met één toets af.
  if (!eenvoudig && !inz.item) return "";
  return `${vakje.id}::${eenvoudig ? "" : inz.item}`;
}

/** De keuzes bij een bingo-screenshot; hoort in een formulier met de actie `beoordeel`. */
export function BingoVelden({ inz, vakjes, teams }: { inz: Inzending; vakjes: BingoVakje[]; teams: BingoTeam[] }) {
  return (
    <>
      <input type="hidden" name="id" value={inz.id} />
      <input type="hidden" name="bingo_id" value={inz.bingo_id} />
      <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
        <div>
          <label className="label" htmlFor="keuze">Tegel en item</label>
          <Keuzelijst id="keuze" name="keuze" className="veld" defaultValue={standaardKeuze(inz, vakjes)}>
            <option value="">Kies een tegel…</option>
            {vakjes.map((v) => {
              const items = itemsVan(v);
              if (items.length === 1 && !eisOmschrijving(v)) {
                return <option key={v.id} value={`${v.id}::`}>{v.positie + 1}. {v.naam}</option>;
              }
              return (
                <optgroup key={v.id} label={`${v.positie + 1}. ${v.naam}`}>
                  {items.map((i) => <option key={i.naam} value={`${v.id}::${i.naam}`}>{i.naam}</option>)}
                  <option value={`${v.id}::`}>Hele tegel in één keer af</option>
                </optgroup>
              );
            })}
          </Keuzelijst>
        </div>
        <div>
          <label className="label" htmlFor="aantal">Aantal</label>
          <input id="aantal" name="aantal" type="number" min={1} max={1000} defaultValue={inz.aantal ?? inz.ai?.aantal ?? 1} className="veld" />
        </div>
      </div>
      {teams.length > 1 && (
        <div>
          <label className="label" htmlFor="team_id">Team</label>
          <Keuzelijst id="team_id" name="team_id" defaultValue={inz.team_id ?? ""} className="veld">
            {teams.map((t) => <option key={t.id} value={t.id}>{t.naam}</option>)}
          </Keuzelijst>
        </div>
      )}
      <Toelichting reden="Reden bij afkeuren (optioneel)" />
    </>
  );
}

/** Reden en les staan ingeklapt: meestal is Goedkeuren of Afkeuren genoeg. */
export function Toelichting({ reden }: { reden: string }) {
  // Alleen de eigenaar leert de AI iets; de server controleert dat opnieuw.
  const { eigenaar } = useMenu();
  return (
    <details>
      <summary className="flex min-h-9 cursor-pointer items-center text-sm text-tekst-2 hover:text-tekst">{eigenaar ? "+ Reden of les voor de AI toevoegen" : "+ Reden toevoegen"}</summary>
      <div className="mt-2 space-y-2">
        <input name="reden" maxLength={200} placeholder={reden} aria-label="Reden bij afkeuren" className="veld" />
        {eigenaar && <input name="les" maxLength={500} placeholder="Les voor de AI, bv. kleine iconen in de kist tellen ook"
          aria-label="Les voor de AI (optioneel)" className="veld" />}
      </div>
    </details>
  );
}
