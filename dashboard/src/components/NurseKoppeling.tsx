import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { koppelNurse, ontkoppelNurse } from "@/lib/acties-nurses";

const LIJST_ID = "mains-lijst";

/** Namen voor het main-veld. Eén keer op de pagina zetten; alle formulieren gebruiken dezelfde lijst. */
export function MainsLijst({ namen }: { namen: string[] }) {
  return <datalist id={LIJST_ID}>{namen.map((n) => <option key={n} value={n} />)}</datalist>;
}

type Nurse = { id: string; rsn: string };

export function KoppelNurse({ nurse, main }: { nurse: Nurse; main?: string | null }) {
  return (
    <ActieFormulier actie={koppelNurse} className="w-full max-w-sm text-left">
      <input type="hidden" name="id" value={nurse.id} />
      <div className="flex items-center gap-2">
        <input key={main ?? ""} name="main" list={LIJST_ID} defaultValue={main ?? ""} placeholder="RSN van de main" autoComplete="off"
          aria-label={`Main van ${nurse.rsn}`} className="veld min-w-0 flex-1" />
        <Knop variant="secundair">{main ? "Wijzigen" : "Koppelen"}</Knop>
      </div>
    </ActieFormulier>
  );
}

export function OntkoppelNurse({ nurse, main }: { nurse: Nurse; main: string }) {
  return (
    <ActieFormulier actie={ontkoppelNurse}>
      <input type="hidden" name="id" value={nurse.id} />
      <input type="hidden" name="rsn" value={nurse.rsn} />
      <input type="hidden" name="main" value={main} />
      <Knop variant="ghost" klein>Loskoppelen</Knop>
    </ActieFormulier>
  );
}
