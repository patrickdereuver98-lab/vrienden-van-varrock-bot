import type { Metadata } from "next";

import { TekstEditor } from "@/components/TekstEditor";
import { PaginaKop } from "@/components/ui";
import type { OpgeslagenTekst } from "@/lib/data";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { DEFINITIES, type TekstDefinitie } from "@/lib/domein/teksten";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Teksten" };

const GROEPEN = [
  {
    groep: "bericht", titel: "Vaste teksten",
    uitleg: "Welkom, regels, felicitaties en rank-ups. Deze gaan altijd mee, of dienen als terugval als AI uit staat of niet reageert.",
  },
  {
    groep: "ai", titel: "AI-opdrachten (Gemini)",
    uitleg: "Wat de bot aan Gemini vraagt voor de leuke korte berichtjes. Staat 'AI-teksten' uit bij Bot-instellingen, of lukt het niet, dan gebruikt de bot de vaste teksten. Placeholders zoals {wie} vult de bot zelf in.",
  },
] as const;

function Editors({ lijst, opgeslagen }: { lijst: TekstDefinitie[]; opgeslagen: Record<string, OpgeslagenTekst> }) {
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {lijst.map((d) => {
        const rij = opgeslagen[d.key];
        return (
          <TekstEditor
            key={d.key} definitie={d} huidig={rij?.inhoud ?? d.standaard} aangepast={!!rij}
            info={rij ? `Aangepast ${toonTijd(rij.updated_at)} door ${rij.updated_by ?? "onbekend"}` : "Standaardtekst"}
          />
        );
      })}
    </div>
  );
}

export default async function TekstenPagina() {
  await vereisBeheerder();
  const opgeslagen = await data.teksten();
  return (
    <>
      <PaginaKop titel="Teksten" uitleg="Alles wat de bot zegt. Wijzigingen gelden vanaf het volgende bericht." />
      <div className="space-y-10">
        {GROEPEN.map((g) => (
          <section key={g.groep}>
            <h2 className="text-lg font-semibold text-white">{g.titel}</h2>
            <p className="mb-4 mt-1 max-w-3xl text-sm text-slate-400">{g.uitleg}</p>
            <Editors lijst={DEFINITIES.filter((d) => d.groep === g.groep)} opgeslagen={opgeslagen} />
          </section>
        ))}
      </div>
    </>
  );
}
