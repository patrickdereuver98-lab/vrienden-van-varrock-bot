import type { Metadata } from "next";

import { TekstEditor } from "@/components/TekstEditor";
import { PaginaKop } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { DEFINITIES } from "@/lib/domein/teksten";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Teksten" };

export default async function TekstenPagina() {
  await vereisBeheerder();
  const opgeslagen = await data.teksten();
  return (
    <>
      <PaginaKop titel="Teksten" uitleg="De vaste teksten van de bot. Felicitaties schrijft de bot normaal met AI; deze teksten gebruikt hij als AI uit staat of niet reageert. Wijzigingen gelden vanaf het volgende bericht." />
      <div className="grid gap-6 xl:grid-cols-2">
        {DEFINITIES.map((d) => {
          const rij = opgeslagen[d.key];
          return (
            <TekstEditor
              key={d.key} definitie={d} huidig={rij?.inhoud ?? d.standaard} aangepast={!!rij}
              info={rij ? `Aangepast ${toonTijd(rij.updated_at)} door ${rij.updated_by ?? "onbekend"}` : "Standaardtekst"}
            />
          );
        })}
      </div>
    </>
  );
}
