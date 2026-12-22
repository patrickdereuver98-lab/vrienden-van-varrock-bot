import type { Metadata } from "next";
import { Onderwerpen } from "@/components/Onderwerpen";
import { redirect } from "next/navigation";

import { TekstEditor } from "@/components/TekstEditor";
import { Zoekbalk } from "@/components/Zoekbalk";
import { LegeStaat, PaginaKop } from "@/components/ui";
import type { OpgeslagenTekst } from "@/lib/data";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { INSTELLING_TABS } from "@/lib/domein/instelling-tabs";
import { DEFINITIES, type TekstDefinitie } from "@/lib/domein/teksten";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Vaste teksten" };

const GROEPEN = [
  {
    groep: "bericht", titel: "Vaste teksten",
    uitleg: "Welkom, regels, felicitaties, rank-ups en DM's. Deze gaan altijd mee, of dienen als terugval als de AI uit staat of niet reageert.",
  },
] as const;
// De AI-opdrachten staan op /ai: alleen de eigenaar mag ze zien en wijzigen.

function Editors({ lijst, opgeslagen, openAlles, serverEmojis }: {
  lijst: TekstDefinitie[]; opgeslagen: Record<string, OpgeslagenTekst>; openAlles: boolean; serverEmojis: string[];
}) {
  return (
    <div className="flex flex-col gap-3">
      {lijst.map((d) => {
        const rij = opgeslagen[d.key];
        return (
          <TekstEditor
            serverEmojis={serverEmojis} key={d.key} definitie={d} huidig={rij?.inhoud ?? d.standaard} aangepast={!!rij} open={openAlles}
            info={rij ? `Aangepast ${toonTijd(rij.updated_at)} door ${rij.updated_by ?? "onbekend"}` : "Standaardtekst"}
          />
        );
      })}
    </div>
  );
}

export default async function TekstenPagina({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; aangepast?: string }> }) {
  await vereisBeheerder();
  const ruw = await searchParams;
  if (ruw.tab === "ai") redirect(`/ai?${new URLSearchParams({ tab: "opdrachten", ...(ruw.q ? { q: ruw.q } : {}) })}`);
  const p = ruw;
  const [opgeslagen, serverEmojis] = await Promise.all([data.teksten(), data.serverEmojis()]);
  const zoek = (p.q ?? "").trim().toLowerCase();
  const alleenAangepast = p.aangepast === "1";
  const past = (d: TekstDefinitie) => (!alleenAangepast || !!opgeslagen[d.key])
    && (!zoek || [d.titel, d.uitleg, d.key, opgeslagen[d.key]?.inhoud ?? d.standaard].some((t) => t.toLowerCase().includes(zoek)));
  const tab = GROEPEN[0].groep;
  const groep = GROEPEN.find((g) => g.groep === tab)!;
  const lijst = DEFINITIES.filter((d) => d.groep === tab && past(d));
  const extra = Object.fromEntries(Object.entries({ q: p.q, aangepast: p.aangepast }).filter(([, v]) => v)) as Record<string, string>;
  return (
    <>
      <PaginaKop titel="Instellingen" />
      <Onderwerpen items={INSTELLING_TABS} actief="teksten" basis="/instellingen">
      <Zoekbalk placeholder="Zoek op titel of tekst" waarden={extra}
        aantal={lijst.length} totaal={DEFINITIES.filter((d) => d.groep === tab).length} eenheid="teksten"
        filters={[{ naam: "aangepast", label: "Soort", opties: [{ waarde: "1", label: "Alleen aangepast" }] }]} />
      <p className="mb-4 max-w-3xl text-sm text-tekst-2">{groep.uitleg}</p>
      {lijst.length
        ? <Editors lijst={lijst} opgeslagen={opgeslagen} openAlles={lijst.length === 1} serverEmojis={serverEmojis} />
        : <LegeStaat>Geen teksten gevonden. Pas je zoekopdracht aan of zet het filter uit.</LegeStaat>}
      </Onderwerpen>
    </>
  );
}
