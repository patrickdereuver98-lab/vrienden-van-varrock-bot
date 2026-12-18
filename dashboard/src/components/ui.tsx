import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

export function PaginaKop({ titel, uitleg, children }: { titel: string; uitleg?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-white">{titel}</h1>
        {uitleg && <p className="mt-1 max-w-3xl text-sm text-slate-400">{uitleg}</p>}
      </div>
      {children}
    </div>
  );
}

export function Kaart({ titel, children, className = "", actie }: {
  titel?: string; children: ReactNode; className?: string; actie?: ReactNode;
}) {
  return (
    <section className={`min-w-0 rounded-lg border border-paneel-rand bg-paneel p-5 ${className}`}>
      {(titel || actie) && (
        <div className="mb-4 flex items-center justify-between gap-2">
          {titel && <h2 className="text-sm font-semibold uppercase tracking-wide text-goud">{titel}</h2>}
          {actie}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kerncijfer({ label, waarde, toelichting }: { label: string; waarde: ReactNode; toelichting?: string }) {
  return (
    <div className="rounded-lg border border-paneel-rand bg-paneel p-4">
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-white">{waarde}</div>
      {toelichting && <div className="mt-1 text-xs text-slate-500">{toelichting}</div>}
    </div>
  );
}

const BADGE_KLEUREN = {
  goed: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
  waarschuwing: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
  fout: "bg-rose-500/15 text-rose-300 ring-rose-500/30",
  neutraal: "bg-slate-500/15 text-slate-300 ring-slate-500/30",
  goud: "bg-goud/15 text-goud-licht ring-goud/30",
};
export type BadgeSoort = keyof typeof BADGE_KLEUREN;

export function Badge({ soort = "neutraal", children }: { soort?: BadgeSoort; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${BADGE_KLEUREN[soort]}`}>
      {children}
    </span>
  );
}

type MetKinderen = { children?: ReactNode };

/** Geeft elke <td> het label van zijn kolom mee, zodat de tabel op een telefoon als kaartjes kan stapelen. */
function metLabels(knopen: ReactNode, koppen: string[]): ReactNode {
  return Children.map(knopen, (knoop) => {
    if (!isValidElement<MetKinderen>(knoop)) return knoop;
    if (knoop.type === "tr") {
      let kolom = 0;
      const cellen = Children.map(knoop.props.children, (cel) => {
        if (!isValidElement<{ "data-label"?: string; colSpan?: number }>(cel) || cel.type !== "td") return cel;
        const label = koppen[kolom] ?? "";
        kolom += cel.props.colSpan ?? 1;
        if (cel.props["data-label"] !== undefined) return cel; // de pagina koos zelf een label
        return cloneElement(cel as ReactElement<{ "data-label"?: string }>, { "data-label": label });
      });
      return cloneElement(knoop, undefined, cellen);
    }
    // Fragmenten en andere wrappers: naar binnen kijken.
    return knoop.props.children !== undefined ? cloneElement(knoop, undefined, metLabels(knoop.props.children, koppen)) : knoop;
  });
}

/** Tabel die op brede schermen een gewone tabel is en op een telefoon per rij een kaartje wordt. */
export function Tabel({ koppen, children, leeg }: { koppen: string[]; children: ReactNode; leeg?: boolean }) {
  if (leeg) return <p className="text-sm text-slate-500">Niets om te tonen.</p>;
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="tabel-stapel w-full text-left text-sm">
        <thead className="border-b border-paneel-rand text-xs uppercase tracking-wide text-slate-400">
          <tr>{koppen.map((k, i) => <th key={`${k}-${i}`} className="whitespace-nowrap px-3 py-2 font-medium">{k}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-paneel-rand/60 [&_td]:px-3 [&_td]:py-2">{metLabels(children, koppen)}</tbody>
      </table>
    </div>
  );
}

export function Melding({ soort, children }: { soort: "info" | "waarschuwing"; children: ReactNode }) {
  const kleur = soort === "waarschuwing"
    ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
    : "border-sky-500/40 bg-sky-500/10 text-sky-200";
  return <div className={`mb-6 rounded-lg border px-4 py-3 text-sm ${kleur}`}>{children}</div>;
}
