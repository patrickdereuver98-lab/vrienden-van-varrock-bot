import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { startOpdracht } from "@/lib/acties";

/** Knop die de bot de lijst met kanalen en rollen laat ophalen; `gevuld` = de lijst is er al. */
export function VernieuwLijsten({ gevuld }: { gevuld: boolean }) {
  return (
    <ActieFormulier actie={startOpdracht} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="soort" value="server_lijsten" />
      <Knop variant="secundair" klein>Lijst vernieuwen</Knop>
      <span className="text-hulp text-tekst-3">
        {gevuld
          ? "Nieuw kanaal of nieuwe rol? De bot haalt de lijst elke 6 uur op, of nu met deze knop."
          : "De bot heeft de kanalen en rollen nog niet opgehaald. Klik op Lijst vernieuwen; tot die tijd vul je een ID in."}
      </span>
    </ActieFormulier>
  );
}
