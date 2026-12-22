// Eventpagina: wanneer het event speelt en wat de bot ervoor in Discord zet. Puur, dus testbaar.
// De momenten volgen bepaal_triggers in de bot: een herinnering `herinnering` minuten voor start en einde.

import { toonTijd } from "./tijd";

export type BotStap = { titel: string; wanneer: string; klaar: boolean; bezig?: boolean };

type Invoer = {
  status: string; start: string; eind: string; metric: string; aangekondigd: boolean;
  herinnering: number; standInterval: number;
};

/** "start …", "nog 5 dagen" of de status in woorden. */
export function eventMoment(status: string, start: string, eind: string, label: string, nu: Date = new Date()): string {
  if (status === "gepland") return `start ${toonTijd(start, "kort")}`;
  if (status !== "actief") return label;
  const dagen = Math.ceil((Date.parse(eind) - nu.getTime()) / 86_400_000);
  return dagen > 1 ? `nog ${dagen} dagen` : `eindigt ${toonTijd(eind, "kort")}`;
}

export function botStappen(e: Invoer, nu: Date = new Date()): BotStap[] {
  const open = ["gepland", "actief", "uitslag"].includes(e.status);
  const herinnering = (titel: string, iso: string): BotStap => {
    const moment = Date.parse(iso) - e.herinnering * 60_000;
    const tekst = toonTijd(new Date(moment).toISOString(), "kort");
    // De bot slaat een herinnering soms over (laat aangemaakt, bot uit), dus vink niets af.
    return { titel, klaar: false, wanneer: moment < nu.getTime() ? `moment voorbij (${tekst})` : tekst };
  };
  const stappen: BotStap[] = [
    { titel: "Aankondiging", klaar: e.aangekondigd,
      wanneer: e.aangekondigd ? "staat in #events" : open ? "binnen een minuut in #events" : "niet geplaatst" },
    herinnering("Herinnering voor de start", e.start),
  ];
  // Zonder boss of skill is er geen stand, laatste oproep of uitslag.
  if (!e.metric) return stappen;
  return [
    ...stappen,
    { titel: "Live stand", klaar: e.status === "afgelopen", bezig: e.status === "actief", wanneer: `elke ${e.standInterval} min bijgewerkt` },
    herinnering("Laatste oproep", e.eind),
    { titel: "Uitslag", klaar: e.status === "afgelopen", bezig: e.status === "uitslag", wanneer: toonTijd(e.eind, "kort") },
  ];
}
