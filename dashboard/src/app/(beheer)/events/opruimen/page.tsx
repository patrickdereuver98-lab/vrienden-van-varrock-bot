import type { Metadata } from "next";

import { Kaart, LegeStaat, PaginaKop } from "@/components/ui";
import { vereisEigenaar } from "@/lib/auth";
import { eventRegels } from "@/lib/event-regels";

import { OpruimLijst } from "./Lijst";

export const metadata: Metadata = { title: "Events opruimen" };

const SOORT: Record<string, string> = {
  BOTW: "Boss of the Week", SOTW: "Skill of the Week", LOS: "Eigen event", DROP: "Drop-event", BINGO: "Bingo", STEM: "Stemming",
};

export default async function OpruimPagina() {
  await vereisEigenaar();
  const { regels } = await eventRegels();
  const rijen = [...regels].sort((a, b) => b.volgorde - a.volgorde).map((r) => ({
    waarde: `${r.soort === "BINGO" ? "bingo" : r.soort === "STEM" ? "stem" : "event"}:${r.sleutel}`,
    titel: r.titel, soort: SOORT[r.soort] ?? r.soort, wanneer: r.wanneer, stand: r.stand ?? "",
    prijzenOpen: r.groep === "wacht" && !!r.stand?.includes("uitkeren"),
  }));

  return (
    <>
      <PaginaKop titel="Events opruimen" terug={{ href: "/events", label: "Events" }} />
      <p className="mb-4 max-w-2xl text-sm text-tekst-2">
        Wissen is definitief: ook de uitslag, prijzen, inzendingen en leaderboardpunten van dat event verdwijnen.
        Berichten, agenda-items en kanalen die al in Discord staan blijven daar staan; die haal je zelf weg.
      </p>
      <Kaart lijst className="max-w-2xl">
        {rijen.length ? <OpruimLijst rijen={rijen} /> : <LegeStaat>Er zijn geen events.</LegeStaat>}
      </Kaart>
    </>
  );
}
