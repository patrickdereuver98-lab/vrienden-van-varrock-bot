// Donaties aan de clanpot voor de ledenomgeving van vriendenvv.nl: alleen voor ingelogde clanleden. Alleen naam,
// bedrag en datum worden opgebouwd: nooit Discord-ID's, screenshots, houders of redenen.
import { gp } from "./clanpot";

export type DonatieRij = { wie: string | null; bedrag: number; created_at: string };
export type Donaties = {
  waarde: number; tekst: string;
  donaties: { naam: string; bedrag: number; tekst: string; datum: string }[];
};

export function donatieOverzicht(stand: number, rijen: DonatieRij[]): Donaties {
  return {
    waarde: Number(stand), tekst: gp(Number(stand)),
    donaties: rijen.map((r) => ({
      naam: r.wie?.trim() || "Onbekend", bedrag: Number(r.bedrag), tekst: gp(Number(r.bedrag)), datum: r.created_at,
    })),
  };
}
