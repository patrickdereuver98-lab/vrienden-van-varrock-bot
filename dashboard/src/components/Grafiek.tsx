import type { Punt } from "@/lib/domein/statistiek";
import { netteMax } from "@/lib/domein/statistiek";

// Grafieken zonder bibliotheek: HTML + Tailwind, server-side gerenderd.
// Volgens de dataviz-regels: één reeks (geen legenda), dunne staven met afgeronde top op de basislijn,
// 2px tussenruimte, rustige rasterlijnen, tooltip bij hover/focus en altijd een tabelweergave.

function Tooltip({ punt, eenheid }: { punt: Punt; eenheid: [string, string] }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border border-paneel-rand bg-paneel-hoog px-2.5 py-1.5 text-xs shadow-lg group-hover:block group-focus-visible:block"
    >
      <span className="block text-tekst-3">{punt.detail}</span>
      <span className="font-semibold text-white">{punt.waarde}</span>{" "}
      <span className="text-tekst-2">{punt.waarde === 1 ? eenheid[0] : eenheid[1]}</span>
    </span>
  );
}

function TabelWeergave({ punten, kop, eenheid }: { punten: Punt[]; kop: string; eenheid: string }) {
  return (
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer select-none text-tekst-3 hover:text-tekst-2">Toon als tabel</summary>
      <table className="mt-2 w-full text-left tabular-nums">
        <thead className="text-hulp text-tekst-3">
          <tr><th scope="col" className="py-1 font-medium">{kop}</th><th scope="col" className="py-1 text-right font-medium">{eenheid}</th></tr>
        </thead>
        <tbody className="divide-y divide-paneel-rand/70">
          {punten.map((p) => (
            <tr key={p.detail}><td className="py-1 text-tekst-2">{p.detail}</td><td className="py-1 text-right">{p.waarde}</td></tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Staafgrafiek over tijd (één reeks). `eenheid` = [enkelvoud, meervoud]. */
export function Staafgrafiek({ punten, eenheid, beschrijving, tabelKop = "Periode" }: {
  punten: Punt[]; eenheid: [string, string]; beschrijving: string; tabelKop?: string;
}) {
  const max = netteMax(Math.max(0, ...punten.map((p) => p.waarde)));
  const ticks = [max, max / 2, 0];
  const elkeLabel = punten.length > 8 ? 2 : 1;
  return (
    <figure>
      <figcaption className="sr-only">{beschrijving}</figcaption>
      <div className="flex gap-2">
        {/* y-as */}
        <div aria-hidden className="flex h-44 flex-col justify-between pb-0 text-right text-xs tabular-nums text-tekst-3">
          {ticks.map((t) => <span key={t} className="-my-1.5 leading-3">{Number.isInteger(t) ? t : t.toFixed(1)}</span>)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-44">
            {/* rasterlijnen */}
            <div aria-hidden className="absolute inset-0 flex flex-col justify-between">
              {ticks.map((t) => <div key={t} className={`border-t ${t === 0 ? "border-tekst-3/40" : "border-paneel-rand/70"}`} />)}
            </div>
            <ul className="relative flex h-full items-end gap-0.5">
              {punten.map((p) => (
                <li key={p.detail} className="flex h-full flex-1 items-end justify-center">
                  <div
                    tabIndex={0} role="img" aria-label={`${p.detail}: ${p.waarde} ${p.waarde === 1 ? eenheid[0] : eenheid[1]}`}
                    className="group relative flex h-full w-full max-w-7 items-end justify-center rounded-t outline-offset-0"
                  >
                    <div
                      className="w-full rounded-t-[4px] bg-reeks transition-colors group-hover:bg-goud-licht group-focus-visible:bg-goud-licht"
                      style={{ height: `${(p.waarde / max) * 100}%`, minHeight: p.waarde ? 2 : 0 }}
                    />
                    <Tooltip punt={p} eenheid={eenheid} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div aria-hidden className="mt-2 flex gap-0.5 text-hulp text-tekst-3">
            {punten.map((p, i) => (
              <span key={p.detail} className="flex-1 truncate text-center">
                {(punten.length - 1 - i) % elkeLabel === 0 ? p.label : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
      <TabelWeergave punten={punten} kop={tabelKop} eenheid={eenheid[1][0].toUpperCase() + eenheid[1].slice(1)} />
    </figure>
  );
}

/** Liggende staven met het getal ernaast (één reeks), bv. leden per rank. */
export function Balklijst({ punten, eenheid, beschrijving }: {
  punten: Punt[]; eenheid: [string, string]; beschrijving: string;
}) {
  const max = Math.max(1, ...punten.map((p) => p.waarde));
  const totaal = punten.reduce((s, p) => s + p.waarde, 0);
  return (
    <figure>
      <figcaption className="sr-only">{beschrijving}</figcaption>
      <ul className="flex flex-col gap-3">
        {punten.map((p) => (
          <li key={p.label} className="grid grid-cols-[6.5rem_1fr_2.5rem] items-center gap-3 text-sm">
            <span className="truncate text-tekst-2">{p.label}</span>
            <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-reeks-zacht">
              <span className="block h-full rounded-full bg-reeks" style={{ width: `${(p.waarde / max) * 100}%` }} />
            </span>
            <span className="text-right font-medium tabular-nums text-white">
              {p.waarde}<span className="sr-only"> {p.waarde === 1 ? eenheid[0] : eenheid[1]}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-hulp text-tekst-3">Totaal {totaal} {totaal === 1 ? eenheid[0] : eenheid[1]}</p>
    </figure>
  );
}
