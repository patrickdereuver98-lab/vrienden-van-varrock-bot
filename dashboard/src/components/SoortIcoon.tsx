import { Flag, Gem, Grid3x3, Pickaxe, Swords, Vote, type LucideIcon } from "lucide-react";

/** Eventsoort → kleur en icoon, overal in het dashboard hetzelfde. Zet de naam van de soort er altijd bij. */
const SOORT: Record<string, { icoon: LucideIcon; vlak: string; naam: string }> = {
  BOTW: { icoon: Swords, vlak: "bg-soort-botw", naam: "Boss of the Week" },
  SOTW: { icoon: Pickaxe, vlak: "bg-soort-sotw", naam: "Skill of the Week" },
  DROP: { icoon: Gem, vlak: "bg-soort-drop", naam: "Drop-event" },
  BINGO: { icoon: Grid3x3, vlak: "bg-soort-bingo", naam: "Bingo" },
  STEM: { icoon: Vote, vlak: "bg-soort-stem", naam: "Stemming" },
  LOS: { icoon: Flag, vlak: "bg-soort-los", naam: "Eigen event" },
};

const soortVan = (soort: string) => SOORT[soort] ?? SOORT.LOS;
export const soortNaam = (soort: string) => soortVan(soort).naam;

export function SoortIcoon({ soort, klein = false }: { soort: string; klein?: boolean }) {
  const { icoon: Icoon, vlak } = soortVan(soort);
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center text-white ${klein ? "size-7 rounded-lg" : "size-10 rounded-xl"} ${vlak}`}>
      <Icoon className={klein ? "size-4" : "size-5"} />
    </span>
  );
}
