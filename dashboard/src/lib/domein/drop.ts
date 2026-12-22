// Drop-events (bv. het Barrows-event): invoer controleren en tonen. Zelfde regels als
// src/services/drop_event_engine.py in de bot; de bot rekent de stand en de uitslag uit.

export const MAX_ITEMS = 100;
export const PLACEHOLDERS = ["titel", "datum", "start", "einde", "inleveren_tot", "pot", "hoofdprijs", "wachtwoord", "kanaal"] as const;

/** 20_000_000 → "20m", 3_330_000 → "3,33m", 450_000 → "450k", 800 → "800 gp" (zoals gp_tekst in de bot). */
export function gpTekst(gp: number): string {
  const n = Math.trunc(gp);
  const kort = (x: number, dec: number) => x.toFixed(dec).replace(/\.?0+$/, "").replace(".", ",");
  if (Math.abs(n) >= 1_000_000) return `${kort(n / 1_000_000, 2)}m`;
  if (Math.abs(n) >= 1_000) return `${kort(n / 1_000, 1)}k`;
  return `${n} gp`;
}

/** "20m", "2,5M gp", "500k", "1500000" → gp. Onleesbaar → null. */
export function leesGp(tekst: string): number | null {
  const t = tekst.trim().toLowerCase().replace(/gp/g, "").replace(/\s+/g, "");
  if (!t) return 0;
  const m = /^(\d+(?:[.,]\d+)?)([kmb]?)$/.exec(t);
  if (!m) return null;
  const factor = { "": 1, k: 1_000, m: 1_000_000, b: 1_000_000_000 }[m[2] as "" | "k" | "m" | "b"];
  return Math.round(Number(m[1].replace(",", ".")) * factor);
}

/** Eén item per regel (of komma's); dubbele en lege vallen weg. */
export function parseItems(tekst: string): string[] {
  const uit: string[] = [];
  for (const deel of tekst.split(/[\n,;]/)) {
    const naam = deel.trim().slice(0, 80);
    if (naam && !uit.some((u) => u.toLowerCase() === naam.toLowerCase())) uit.push(naam);
  }
  return uit.slice(0, MAX_ITEMS);
}

export type DropRegels = {
  items: string[]; pot_gp: number; hoofdprijs_gp: number; afronding_gp: number; drempel: number;
  automatisch: boolean; tijd_controleren: boolean; screenshot_tijdzone: string; marge_minuten: number;
};

export const STANDAARD_REGELS: DropRegels = {
  items: [], pot_gp: 0, hoofdprijs_gp: 0, afronding_gp: 10_000, drempel: 0.8, automatisch: true,
  tijd_controleren: true, screenshot_tijdzone: "UTC", marge_minuten: 15,
};

/** Regels uit de database (jsonb), robuust tegen ontbrekende velden. */
export function regelsUit(waarde: unknown): DropRegels {
  const w = (waarde && typeof waarde === "object" ? waarde : {}) as Record<string, unknown>;
  const getal = (v: unknown, std: number) => (typeof v === "number" && Number.isFinite(v) ? v : std);
  return {
    items: Array.isArray(w.items) ? w.items.filter((i): i is string => typeof i === "string" && !!i.trim()) : [],
    pot_gp: getal(w.pot_gp, 0),
    hoofdprijs_gp: getal(w.hoofdprijs_gp, 0),
    afronding_gp: getal(w.afronding_gp, 10_000),
    drempel: getal(w.drempel, 0.8),
    automatisch: w.automatisch !== false,
    tijd_controleren: w.tijd_controleren !== false,
    screenshot_tijdzone: typeof w.screenshot_tijdzone === "string" ? w.screenshot_tijdzone : "UTC",
    marge_minuten: getal(w.marge_minuten, 15),
  };
}

/** Controleert een nieuw drop-event. Geeft [veld, fout] of null. */
export function valideerDropEvent(v: {
  titel: string; start: Date; eind: Date; items: string[]; pot: number | null; hoofdprijs: number | null;
  wachtwoord: string; kanaal: string; marge: number;
}, nu: Date = new Date()): [string, string] | null {
  if (!v.titel.trim()) return ["titel", "Geef het event een titel."];
  if (v.titel.trim().length > 90) return ["titel", "De titel mag maximaal 90 tekens zijn."];
  if (v.eind <= v.start) return ["eind", "De eindtijd moet na de starttijd liggen."];
  if (v.eind <= nu) return ["eind", "Dit event zou al voorbij zijn. Kies een eindtijd in de toekomst."];
  if (v.eind.getTime() - v.start.getTime() > 7 * 86_400_000) return ["eind", "Een drop-event mag maximaal 7 dagen duren."];
  if (!v.items.length) return ["items", "Zet minstens één item in de lijst."];
  if (v.pot === null || v.pot < 0) return ["pot", "Schrijf de pot als bv. 20m of 500k."];
  if (v.hoofdprijs === null || v.hoofdprijs < 0) return ["hoofdprijs", "Schrijf de hoofdprijs als bv. 5m (of 0)."];
  if (!v.wachtwoord.trim()) return ["wachtwoord", "Kies een wachtwoord."];
  if (v.wachtwoord.trim().length > 40) return ["wachtwoord", "Het wachtwoord mag maximaal 40 tekens zijn."];
  if (!/^\d{15,22}$/.test(v.kanaal)) return ["kanaal", "Vul het kanaal-ID in (rechtsklik op het kanaal > ID kopiëren)."];
  if (!Number.isInteger(v.marge) || v.marge < 0 || v.marge > 240) return ["marge", "Inlevermarge: 0 tot 240 minuten."];
  return null;
}

export type Controle = { naam: string; uitkomst: "goed" | "twijfel" | "fout"; tekst: string };
export type DropItem = { naam: string; aantal: number };
export type DropAi = {
  rsn?: string; datum?: string; tijd?: string; tijd_bron?: string; wachtwoord?: string; plugin_zichtbaar?: boolean;
  bron?: string; items?: DropItem[]; zekerheid?: number; uitleg?: string; lijkt_bewerkt?: boolean;
};

export type DropInzending = {
  id: string; event_id: string; status: string; discord_id: string | null; member_id: string | null;
  naam: string | null; rsn: string | null; items: DropItem[] | null; screenshot_tijd: string | null;
  bestand: string | null; ai: DropAi | null; controles: Controle[] | null; reden: string | null;
  beoordeeld_door: string | null; created_at: string;
};

export type DropStandRegel = { positie: number; rsn: string; items: number; waarde: number };

/** Live stand van een drop-event (door de bot geschreven in events.live_stand). */
export function dropStandUit(waarde: unknown): DropStandRegel[] {
  const w = (waarde && typeof waarde === "object" ? waarde : {}) as { regels?: unknown };
  if (!Array.isArray(w.regels)) return [];
  return w.regels.filter((r): r is DropStandRegel => !!r && typeof r.rsn === "string" && typeof r.items === "number")
    .map((r) => ({ positie: r.positie, rsn: r.rsn, items: r.items, waarde: typeof r.waarde === "number" ? r.waarde : 0 }));
}

export type DropUitslagRegel = { naam: string; items: number; waarde: number; pot: number; prijs: number };
export type DropUitslag = {
  regels: DropUitslagRegel[]; hoofdprijs: string | null; hoofdprijs_uitleg: string; totaal_items: number;
  rest_gp: number; pot_gp: number; hoofdprijs_gp: number;
};

export function dropUitslagUit(waarde: unknown): DropUitslag | null {
  if (!waarde || typeof waarde !== "object" || !Array.isArray((waarde as DropUitslag).regels)) return null;
  return waarde as DropUitslag;
}

/** Items uit het formulier van het nakijken: "Dharok's helm" of "2x Dharok's helm", één per regel. */
export function parseNakijkItems(tekst: string, toegestaan: string[]): { items: DropItem[]; onbekend: string[] } {
  const items: DropItem[] = [];
  const onbekend: string[] = [];
  const zelfde = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const regel of tekst.split(/[\n,;]/)) {
    const t = regel.trim();
    if (!t) continue;
    const m = /^(\d{1,3})\s*x\s+(.+)$/i.exec(t);
    const aantal = m ? Math.max(1, Math.min(100, Number(m[1]))) : 1;
    const naam = (m ? m[2] : t).trim();
    const gevonden = toegestaan.find((i) => zelfde(i, naam));
    if (!gevonden) { onbekend.push(naam); continue; }
    const bestaand = items.find((i) => i.naam === gevonden);
    if (bestaand) bestaand.aantal += aantal;
    else items.push({ naam: gevonden, aantal });
  }
  return { items, onbekend };
}

export function itemsTekst(items: DropItem[] | null | undefined): string {
  return (items ?? []).map((i) => (i.aantal > 1 ? `${i.aantal}x ${i.naam}` : i.naam)).join("\n");
}

/** Voorbeeldwaarden voor het startbericht, in dezelfde vorm als `tekst_waarden` in de bot (NL-tijden uit het formulier). */
export function dropVoorbeeld(tekst: string, v: {
  titel: string; start: string; eind: string; marge: number; pot: string; hoofdprijs: string;
}): string {
  const dag = (d: Date) => new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(d);
  // De velden zijn al Nederlandse tijd; als UTC rekenen houdt de klok gelijk.
  const lees = (lokaal: string) => { const d = new Date(`${lokaal}:00Z`); return Number.isNaN(d.getTime()) ? null : d; };
  const s = lees(v.start);
  const e = lees(v.eind);
  const klok = (d: Date | null) => {
    if (!d || !s) return "…";
    const tijd = d.toISOString().slice(11, 16);
    return d.toISOString().slice(0, 10) === v.start.slice(0, 10) ? tijd : `${dag(d)} ${tijd}`;
  };
  const waarden: Record<string, string> = {
    titel: v.titel || "Titel van je event", datum: s ? dag(s) : "…", start: s ? v.start.slice(11, 16) : "…", einde: klok(e),
    inleveren_tot: klok(e && new Date(e.getTime() + v.marge * 60_000)),
    pot: v.pot || "0 gp", hoofdprijs: v.hoofdprijs || "0 gp", wachtwoord: "jouw-wachtwoord", kanaal: "#inleveren",
  };
  return tekst.replace(/\{(\w+)\}/g, (heel, woord) => waarden[woord] ?? heel);
}
