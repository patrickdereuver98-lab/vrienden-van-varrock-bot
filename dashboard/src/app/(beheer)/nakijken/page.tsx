import { ImageOff } from "lucide-react";
import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BingoVelden } from "@/components/nakijken/BingoVelden";
import { DropVelden } from "@/components/nakijken/DropVelden";
import { Toetsen } from "@/components/nakijken/Toetsen";
import { SoortIcoon } from "@/components/SoortIcoon";
import { LegeStaat, PaginaKop } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import { beoordeel } from "@/lib/acties-bingo";
import { beoordeelDrop } from "@/lib/acties-drop";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { kiesUitRij } from "@/lib/domein/nakijken";
import { geleden, toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Nakijken" };

export default async function NakijkenPagina({ searchParams }: { searchParams: Promise<{ van?: string; id?: string }> }) {
  const door = await vereisBeheerder();
  const p = await searchParams;
  const [alles, vorige] = await Promise.all([data.nakijkRij(), data.laatsteBesluit(door).catch(() => null)]);
  const bronnen = [...new Map(alles.map((i) => [i.vanId, i.vanTitel]))];
  // Is een event klaar, dan blijf je daar; niet ongemerkt door naar een ander.
  const van = p.van;
  const { rij, open, later } = kiesUitRij(van ? alles.filter((i) => i.vanId === van) : alles, p.id);
  const href = (q: { van?: string; id?: string }) => {
    const s = new URLSearchParams(Object.entries(q).filter((x): x is [string, string] => !!x[1])).toString();
    return s ? `/nakijken?${s}` : "/nakijken";
  };
  const url = open?.bestand ? await data.screenshotLink(open.bestand) : null;

  return (
    <>
      <PaginaKop titel="Nakijken" uitleg="Screenshots waar de bot over twijfelde, de oudste eerst. Na je keuze opent de volgende."
        tabs={bronnen.length > 1 ? [
          { href: "/nakijken", label: "Alles", actief: !van, teller: alles.length },
          ...bronnen.map(([id, titel]) => ({ href: href({ van: id }), label: titel, actief: van === id, teller: alles.filter((i) => i.vanId === id).length })),
        ] : undefined} />

      {vorige && (
        <p className="mb-4 text-sm text-tekst-2">
          Laatst {vorige.goed ? "goedgekeurd" : "afgekeurd"}: <strong>{vorige.naam}</strong>.{" "}
          <SnelLink href={vorige.href} className="raak font-semibold text-merk underline">Verkeerd geklikt? Herzien</SnelLink>
        </p>
      )}

      {!open ? (
        <LegeStaat>
          {van && alles.length
            ? <>Hier is alles nagekeken. <SnelLink href="/nakijken" className="font-semibold underline">Nog {alles.length} bij andere events</SnelLink></>
            : "Alles is nagekeken. Twijfelt de bot over een screenshot, dan zie je die hier."}
        </LegeStaat>
      ) : (
        <div className="grid items-start gap-5 max-lg:pb-32 lg:grid-cols-[15rem_minmax(0,1fr)_22rem]">
          <nav aria-label="Na te kijken" className="max-lg:-mx-4 max-lg:overflow-x-auto max-lg:px-4 lg:max-h-[75dvh] lg:overflow-y-auto">
            <ul className="flex gap-2 p-1 lg:flex-col">
              {rij.map((i) => (
                <li key={i.id} className="shrink-0">
                  <SnelLink href={href({ van, id: i.id })} scroll={false} aria-current={i.id === open.id ? "true" : undefined}
                    className={`flex w-56 items-center gap-3 rounded-2xl p-3 lg:w-auto ${i.id === open.id ? "bg-paneel shadow-vlak ring-2 ring-merk" : "hover:bg-paneel"}`}>
                    <SoortIcoon soort={i.soort} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{i.naam}</span>
                      <span className="block truncate text-hulp text-tekst-3">{i.kort}</span>
                    </span>
                    <span className="shrink-0 text-xs text-tekst-3">{geleden(i.created_at).replace(" geleden", "")}</span>
                  </SnelLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="grid min-h-60 place-items-center overflow-hidden rounded-2xl bg-tekst lg:h-[75dvh]">
            {url ? (
              <a href={url} target="_blank" rel="noreferrer" className="block size-full" title="Open op volle grootte">
                {/* eslint-disable-next-line @next/next/no-img-element -- tijdelijke Supabase-link, geen optimalisatie nodig */}
                <img key={open.id} src={url} alt={`Screenshot van ${open.naam}`} className="size-full object-contain max-lg:max-h-[60dvh]" />
              </a>
            ) : (
              <p className="flex items-center gap-2 text-sm text-white/70"><ImageOff aria-hidden className="size-4" /> Geen screenshot</p>
            )}
          </div>

          <div className="rounded-2xl bg-paneel p-5 shadow-vlak">
            <h2 className="breed text-xl">{open.naam}</h2>
            <p className="text-sm text-tekst-3">{open.waar}, {toonTijd(open.created_at, "kort")}</p>
            {open.twijfel && (
              <div className="mt-4 rounded-xl bg-let-op-zacht p-3 text-sm text-let-op">
                <p className="font-semibold">De bot twijfelt</p>
                <p>{open.twijfel}</p>
              </div>
            )}
            {/* key op de gekozen link: na een besluit blijft de melding staan, na Later of een andere keuze niet. */}
            <ActieFormulier key={p.id ?? ""} actie={open.soort === "BINGO" ? beoordeel : beoordeelDrop} className="mt-4 max-lg:[&>[role=alert]]:fixed max-lg:[&>[role=alert]]:inset-x-3 max-lg:[&>[role=alert]]:bottom-36 max-lg:[&>[role=alert]]:z-20 max-lg:[&>[role=alert]]:rounded-xl max-lg:[&>[role=alert]]:bg-fout-zacht max-lg:[&>[role=alert]]:p-3 max-lg:[&>[role=alert]]:shadow-vlak">
              {/* Enter in een tekstveld mag niet goedkeuren. */}
              <button type="submit" disabled hidden aria-hidden />
              <input type="hidden" name="alleen_open" value="1" />
              {/* key: elke screenshot begint met zijn eigen waarden; de melding van de vorige blijft staan. */}
              <div key={open.id} className="space-y-3">
                {open.soort === "BINGO" ? <BingoVelden inz={open.bingo} vakjes={open.vakjes} teams={open.teams} /> : <DropVelden inz={open.drop} />}
              </div>
              {/* Telefoon en tablet: vast onderin. Ruimte tussen de knoppen, zodat je Afkeuren niet per ongeluk raakt. */}
              <div className="vaste-balk mt-4 grid grid-cols-2 gap-2 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-20 max-lg:gap-x-6 max-lg:gap-y-4 max-lg:border-t max-lg:border-paneel-rand max-lg:bg-paneel max-lg:px-4 max-lg:pt-3 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:shadow-vlak">
                <div className="col-span-2 grid" data-toets="g"><Knop naam="besluit" waarde="goed">Goedkeuren</Knop></div>
                <div className={`grid ${later ? "" : "col-span-2"}`} data-toets="a"><Knop naam="besluit" waarde="fout" variant="secundair">Afkeuren</Knop></div>
                {later && <div className="grid" data-toets="l"><SnelLink href={href({ van, id: later.id })} scroll={false} className="knop-secundair">Later</SnelLink></div>}
              </div>
              <p className="mt-2 text-center text-hulp text-tekst-3 max-lg:hidden">Toetsen: G goedkeuren, A afkeuren{later ? ", L later" : ""}</p>
            </ActieFormulier>
          </div>
          <Toetsen />
        </div>
      )}
    </>
  );
}
