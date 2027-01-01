import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Afstaan } from "@/components/Afstaan";
import { wielPrijsUitgekeerd } from "@/lib/acties-wiel";

/** Open prijzen van het Wheel of Pets, met de knop om ze af te vinken. */
export function WielUitkeren({ open }: { open: { id: string; naam: string; pet: string; prijs: string }[] }) {
  return (
    <ul className="space-y-3">
      {open.map((w) => (
        <li key={w.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="min-w-0 flex-1"><span className="font-semibold">{w.naam}</span> · {w.prijs} <span className="text-tekst-2">({w.pet})</span></span>
          <Afstaan id={w.id} klein />
          <ActieFormulier actie={wielPrijsUitgekeerd} stil>
            <input type="hidden" name="id" value={w.id} />
            <input type="hidden" name="uitgekeerd" value="ja" />
            <Knop klein>Markeer uitgekeerd</Knop>
          </ActieFormulier>
        </li>
      ))}
    </ul>
  );
}
