"use client";

import { ActieFormulier, Knop, type Bevestiging } from "@/components/ActieFormulier";
import { annuleerEvent } from "@/lib/acties";
import { verwijderStem } from "@/lib/acties-berichten";
import { bingoActie, verwijderBingo } from "@/lib/acties-bingo";
import type { Regel } from "@/lib/event-regels";

type Soort = NonNullable<Regel["weg"]>;

const KEUZE: Record<Soort, { label: string; actie: typeof annuleerEvent; extra?: string; bevestig: (titel: string) => Bevestiging }> = {
  annuleer: {
    label: "Annuleren", actie: annuleerEvent,
    bevestig: (t) => ({ vraag: `${t} annuleren?`, uitleg: "De bot haalt het agenda-item weg en zet bij de aankondiging dat het niet doorgaat.", ja: "Event annuleren" }),
  },
  "bingo-stop": {
    label: "Stoppen", actie: bingoActie, extra: "stop",
    bevestig: (t) => ({ vraag: `${t} stoppen?`, uitleg: "De bot legt de eindstand vast en plaatst die in Discord. Daarna kun je niet meer verder spelen.", ja: "Bingo stoppen" }),
  },
  "bingo-verwijder": {
    label: "Verwijderen", actie: verwijderBingo,
    bevestig: (t) => ({ vraag: `${t} verwijderen?`, uitleg: "De kaart, items en teams van deze bingo zijn dan weg.", ja: "Bingo verwijderen" }),
  },
  "stem-verwijder": {
    label: "Verwijderen", actie: verwijderStem,
    bevestig: (t) => ({ vraag: `${t} verwijderen?`, uitleg: "De stemming verdwijnt uit het dashboard. Het bericht in Discord blijft staan.", ja: "Stemming verwijderen" }),
  },
};

/** Annuleren, stoppen of verwijderen vanuit de eventlijst, altijd met een bevestiging. */
export function RegelActie({ soort, id, titel }: { soort: Soort; id: string; titel: string }) {
  const k = KEUZE[soort];
  return (
    <ActieFormulier actie={k.actie} stil className="text-right">
      <input type="hidden" name="id" value={id} />
      {k.extra && <input type="hidden" name="actie" value={k.extra} />}
      <Knop variant="gevaar" bevestig={k.bevestig(titel)}>{k.label}</Knop>
    </ActieFormulier>
  );
}
