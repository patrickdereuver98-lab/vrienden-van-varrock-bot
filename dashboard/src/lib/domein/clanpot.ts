// Clanpot in het dashboard. Bedragen lezen en tonen zoals de bot (services/clanpot_engine.py). `leesBedrag` is de
// enige plek waar het dashboard een gp-bedrag leest; drop-events en het wiel gebruiken hem ook.

export type ClanpotMutatie = {
  id: string; soort: "donatie" | "uitkering" | "correctie"; bedrag: number; status: string; wie: string | null; houder: string | null;
  reden: string | null; door: string | null; bestand: string | null; gemeld_op: string | null; created_at: string;
};

const MAAL: Record<string, number> = { "": 1, k: 1e3, m: 1e6, b: 1e9 };
const HOOGSTE = 1e12;

/** "20M", "5,000K", "2.5m" of "1.000.000 gp" → gp. null als het geen bedrag is. */
export function leesBedrag(invoer: string): number | null {
  const tekst = invoer.trim().toLowerCase().replace(/(coins?|gp|\s)/g, "");
  const m = /^(\d+(?:[.,]\d+)*)([kmb]?)$/.exec(tekst);
  if (!m) return null;
  const [, cijfers, maat] = m;
  const delen = cijfers.split(/[.,]/);
  let getal: number;
  // "0.125b" is ook een komma-getal: een duizendtal begint nooit met een losse nul.
  if (maat && delen.length > 1 && (delen[delen.length - 1].length < 3 || delen[0] === "0")) {
    getal = Number(`${delen.slice(0, -1).join("")}.${delen[delen.length - 1]}`);
  } else if (delen.slice(1).every((d) => d.length === 3)) {
    getal = Number(delen.join(""));
  } else return null;
  const uit = Math.round(getal * MAAL[maat]);
  return uit >= 0 && uit <= HOOGSTE ? uit : null;
}

/** 125000000 → "125M". Alleen afkorten als het precies kan. */
export function gp(bedrag: number): string {
  const teken = bedrag < 0 ? "-" : "";
  const n = Math.abs(bedrag);
  for (const [grens, letter] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (n >= grens && (n * 100) % grens === 0) return `${teken}${String(n / grens).replace(".", ",")}${letter}`;
  }
  return `${teken}${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".")} gp`;
}

/** Zoveel donateurs krijgen een eigen regel; zo blijft het bericht ruim binnen de 1800 tekens. */
const MAX_REGELS = 30;

/** De stand, met per RSN wat er sinds het vorige bericht is gedoneerd (grootste eerst). */
export function standBericht(stand: number, donaties: { wie: string | null; bedrag: number }[] = []): string {
  const perRsn = new Map<string, { wie: string; bedrag: number }>();
  for (const d of donaties) {
    const wie = d.wie?.trim() || "Onbekend";
    const nu = perRsn.get(wie.toLowerCase()) ?? { wie, bedrag: 0 };
    perRsn.set(wie.toLowerCase(), { wie: nu.wie, bedrag: nu.bedrag + Number(d.bedrag) });
  }
  if (!perRsn.size) return `💰 De waarde in de clanpot is **${gp(stand)}**. Iedereen bedankt voor het doneren!`;
  const alle = [...perRsn.values()].sort((a, b) => b.bedrag - a.bedrag);
  const regels = alle.slice(0, MAX_REGELS).map((d) => `${d.wie}: ${gp(d.bedrag)}`);
  const rest = alle.slice(MAX_REGELS);
  if (rest.length) regels.push(`en ${rest.length} anderen: ${gp(rest.reduce((som, d) => som + d.bedrag, 0))}`);
  return `💰 Door de recente donaties van:\n${regels.join("\n")}\nis de clanpot verhoogd naar **${gp(stand)}**.`;
}

export function uitkeringBericht(u: { bedrag: number; wie: string | null; reden: string | null }, stand: number): string {
  const bij = u.reden ? ` bij ${u.reden}` : "";
  return `💸 Door de winst van ${u.wie || "onbekend"} van **${gp(Math.abs(u.bedrag))}**${bij} is de clanpot nu **${gp(stand)}**.`;
}

export type ClanpotDeel = { houder: string | null; bedrag: number; uitgekeerd?: number };

/** Ranks die vanzelf een eigen deel in de pot hebben. */
export const HOUDER_RANKS = ["General", "Deputy owner", "Owner"];

export type Beheerder = { rsn: string; discord: string | null };
export type Houder = { houder: string; label: string; bedrag: number; uitgekeerd: number };

/** Alle beheerders (ook met een leeg deel) plus iedereen die al iets in de pot heeft, grootste deel eerst. */
export function houders(beheerders: Beheerder[], delen: ClanpotDeel[]): Houder[] {
  const uit = new Map<string, Houder>();
  for (const b of beheerders) {
    // "NLD | Jesse" zegt meer dan "NLD"; een heel andere Discordnaam juist niet.
    const label = b.discord?.toLowerCase().includes(b.rsn.toLowerCase()) && b.discord.includes("|") ? b.discord : b.rsn;
    uit.set(b.rsn.toLowerCase(), { houder: b.rsn, label, bedrag: 0, uitgekeerd: 0 });
  }
  for (const d of delen) {
    if (!d.houder) continue;
    const nu = uit.get(d.houder.toLowerCase()) ?? { houder: d.houder, label: d.houder, bedrag: 0, uitgekeerd: 0 };
    uit.set(d.houder.toLowerCase(), { ...nu, bedrag: nu.bedrag + Number(d.bedrag), uitgekeerd: nu.uitgekeerd + Number(d.uitgekeerd ?? 0) });
  }
  return [...uit.values()].sort((a, b) => b.bedrag - a.bedrag || a.label.localeCompare(b.label, "nl"));
}

/** Schrijfwijze van een houder die al bestaat, zodat "jesse" en "Jesse" één deel zijn. */
export function zelfdeHouder(naam: string, delen: ClanpotDeel[]): string {
  const schoon = naam.trim().replace(/\s+/g, " ").slice(0, 40);
  return delen.find((d) => d.houder?.toLowerCase() === schoon.toLowerCase())?.houder ?? schoon;
}

export type PrijsRegel = { sleutel: string; rsn: string; prijs: string | null; event: string };
export type PrijsBoeking = { sleutel: string; wie: string; bedrag: number; reden: string };

/** Prijzen → uitkeringen uit de pot. `geenBedrag` = prijzen als "bond" die je niet uit de pot kunt boeken. */
export function prijsBoekingen(prijzen: PrijsRegel[]): { boekingen: PrijsBoeking[]; geenBedrag: PrijsRegel[] } {
  const boekingen: PrijsBoeking[] = [];
  const geenBedrag: PrijsRegel[] = [];
  for (const p of prijzen) {
    const bedrag = leesBedrag(p.prijs ?? "");
    if (bedrag) boekingen.push({ sleutel: p.sleutel, wie: p.rsn.slice(0, 80), bedrag, reden: p.event.slice(0, 200) });
    else geenBedrag.push(p);
  }
  return { boekingen, geenBedrag };
}
