import type { Metadata } from "next";
import Link from "next/link";

import { AiTrainen } from "@/components/AiTrainen";
import { TekstEditor } from "@/components/TekstEditor";
import { LegeStaat, PaginaKop, Tabbladen, kiesTab, type Tab } from "@/components/ui";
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
    uitleg: "Wat de bot aan Gemini vraagt voor de leuke korte berichtjes. Staat 'AI-teksten' uit bij Instellingen, of lukt het niet, dan gebruikt de bot de vaste teksten. Placeholders zoals {wie} vult de bot zelf in.",
  },
] as const;

function Editors({ lijst, opgeslagen, openAlles }: {
  lijst: TekstDefinitie[]; opgeslagen: Record<string, OpgeslagenTekst>; openAlles: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      {lijst.map((d) => {
        const rij = opgeslagen[d.key];
        return (
          <TekstEditor
            key={d.key} definitie={d} huidig={rij?.inhoud ?? d.standaard} aangepast={!!rij} open={openAlles}
            info={rij ? `Aangepast ${toonTijd(rij.updated_at)} door ${rij.updated_by ?? "onbekend"}` : "Standaardtekst"}
          />
        );
      })}
    </div>
  );
}

export default async function TekstenPagina({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; aangepast?: string }> }) {
  await vereisBeheerder();
  const [p, opgeslagen, voorbeelden] = await Promise.all([searchParams, data.teksten(), data.aiVoorbeelden()]);
  const zoek = (p.q ?? "").trim().toLowerCase();
  const alleenAangepast = p.aangepast === "1";
  const past = (d: TekstDefinitie) => (!alleenAangepast || !!opgeslagen[d.key])
    && (!zoek || [d.titel, d.uitleg, d.key, opgeslagen[d.key]?.inhoud ?? d.standaard].some((t) => t.toLowerCase().includes(zoek)));
  const tabs: Tab[] = [...GROEPEN.map((g) => ({
    sleutel: g.groep, label: g.titel,
    teller: zoek || alleenAangepast ? DEFINITIES.filter((d) => d.groep === g.groep && past(d)).length : undefined,
  })), { sleutel: "trainen", label: "AI trainen", teller: voorbeelden.filter((v) => v.actief).length }];
  const tab = kiesTab(tabs, p.tab);
  if (tab === "trainen") {
    return (
      <>
        <PaginaKop titel="Teksten" uitleg="Alles wat de bot zegt. Wijzigingen gelden vanaf het volgende bericht." />
        <Tabbladen tabs={tabs} actief={tab} basis="/teksten" label="Soort teksten" />
        <p className="mb-4 max-w-3xl text-sm text-tekst-2">
          Leer de AI hoe jullie het willen. Bij elke opdracht krijgt Gemini de nieuwste voorbeelden voor die soort mee
          (eerst die van hetzelfde soort event), en bij screenshots de lessen van de staff. Het model zelf verandert niet:
          zet je een voorbeeld uit, dan is het meteen weer weg. Aanpassingen op een AI-concept bij Events komen hier vanzelf bij.
        </p>
        <AiTrainen voorbeelden={voorbeelden} />
      </>
    );
  }
  const groep = GROEPEN.find((g) => g.groep === tab)!;
  const lijst = DEFINITIES.filter((d) => d.groep === tab && past(d));
  const extra = Object.fromEntries(Object.entries({ q: p.q, aangepast: p.aangepast }).filter(([, v]) => v)) as Record<string, string>;
  return (
    <>
      <PaginaKop titel="Teksten" uitleg="Alles wat de bot zegt. Wijzigingen gelden vanaf het volgende bericht." />
      <form method="get" className="mb-4 flex flex-wrap items-center gap-3">
        {tab !== GROEPEN[0].groep && <input type="hidden" name="tab" value={tab} />}
        <label className="sr-only" htmlFor="tekst-zoek">Zoek in teksten</label>
        <input id="tekst-zoek" name="q" type="search" defaultValue={p.q} placeholder="Zoek op titel of tekst" className="veld max-w-sm flex-1" />
        <label className="flex min-h-11 items-center gap-2 text-sm text-tekst">
          <input type="checkbox" name="aangepast" value="1" defaultChecked={alleenAangepast} className="size-4 accent-[var(--color-goud)]" />
          Alleen aangepast
        </label>
        <button type="submit" className="knop-secundair">Zoeken</button>
        {(zoek || alleenAangepast) && <Link href={tab === GROEPEN[0].groep ? "/teksten" : `/teksten?tab=${tab}`} className="text-sm text-tekst-2 hover:text-white">Wissen</Link>}
      </form>
      <Tabbladen tabs={tabs} actief={tab} basis="/teksten" extra={extra} label="Soort teksten" />
      <p className="mb-4 max-w-3xl text-sm text-tekst-2">{groep.uitleg}</p>
      {lijst.length
        ? <Editors lijst={lijst} opgeslagen={opgeslagen} openAlles={lijst.length === 1} />
        : <LegeStaat>Geen teksten gevonden. Pas je zoekopdracht aan of zet het filter uit.</LegeStaat>}
    </>
  );
}
