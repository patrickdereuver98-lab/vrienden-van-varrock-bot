// Teksten die staff vooraf zelf kan schrijven voor de latere berichten van een event.
// Leeg = de bot schrijft het bericht zelf. Ze staan in events.teksten; de bot leest dezelfde sleutels.

export const MAX_EVENTTEKST = 1000;

export const EVENT_TEKSTEN = [
  { sleutel: "herinnering_start", label: "Herinnering voor de start", metStand: false, code: "",
    hulp: "Gaat vlak voor de start de deur uit." },
  { sleutel: "herinnering_einde", label: "Herinnering voor het einde", metStand: true, code: "{leider}",
    hulp: "{leider} wordt de naam die op dat moment bovenaan staat." },
  { sleutel: "uitslag", label: "Tekst bij de uitslag", metStand: true, code: "{winnaar}",
    hulp: "{winnaar} wordt de naam van de winnaar. De eindstand en de prijzen zet de bot eronder." },
] as const;

export type EventTekstSleutel = (typeof EVENT_TEKSTEN)[number]["sleutel"];

/** Welke velden horen bij dit event: zonder boss of skill is er geen stand, dus alleen de start. */
export function tekstenVoor(metric: string) {
  return EVENT_TEKSTEN.filter((t) => metric || !t.metStand);
}

/** Alleen ingevulde teksten van velden die bij het event horen; de rest van `oud` blijft staan. */
export function leesEventTeksten(metric: string, waarde: (sleutel: EventTekstSleutel) => string, oud: Record<string, unknown> = {}) {
  const uit: Record<string, unknown> = { ...oud };
  for (const { sleutel } of tekstenVoor(metric)) {
    const tekst = waarde(sleutel).replace(/\r\n/g, "\n").trim();
    if (tekst) uit[sleutel] = tekst;
    else delete uit[sleutel];
  }
  return uit;
}

/** Het eerste invulwoord dat de bot bij dit bericht niet invult, of null. */
export function onbekendWoord(sleutel: EventTekstSleutel, tekst: string): string | null {
  const code: string = EVENT_TEKSTEN.find((t) => t.sleutel === sleutel)?.code ?? "";
  return (tekst.match(/\{\w+\}/g) ?? []).find((w) => w !== code) ?? null;
}
