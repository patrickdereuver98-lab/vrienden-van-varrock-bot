// Een los bericht of stemming later versturen. De bot pakt de opdracht pas op vanaf `uitvoeren_vanaf`.
import { datumTekst, lokaalNaarUtc } from "./tijd";

export const MAX_INPLAN_DAGEN = 60;
/** Zolang na het moment geldt een nog niet geplaatst bericht gewoon als ingepland (de bot kijkt elke 30 s). */
const SPELING_MS = 2 * 60_000;

/** Waarde van het datum-en-tijdveld (NL-tijd) → moment, of de veldfout. */
export function leesInplanmoment(waarde: string, nu: Date = new Date()): { moment: Date } | { fout: string } {
  let moment: Date;
  try {
    // datumTekst weigert ook data die niet bestaan (31 februari).
    if (!datumTekst(waarde)) throw new Error("ongeldig");
    moment = lokaalNaarUtc(waarde);
  } catch {
    return { fout: "Kies een datum en tijd." };
  }
  if (moment.getTime() <= nu.getTime()) return { fout: "Dat moment is al voorbij. Kies een tijd in de toekomst." };
  if (moment.getTime() > nu.getTime() + MAX_INPLAN_DAGEN * 86_400_000) {
    return { fout: `Plan maximaal ${MAX_INPLAN_DAGEN} dagen vooruit.` };
  }
  return { moment };
}

export const nogIngepland = (vanaf: string, nu: number = Date.now()) => Date.parse(vanaf) > nu - SPELING_MS;
