import type { LucideIcon } from "lucide-react";
import { AlertTriangle, Info } from "lucide-react";
import Link from "next/link";
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

// Bouwstenen van het designsysteem. Kleuren en tekstniveaus staan als tokens in globals.css.

export function PaginaKop({ titel, uitleg, children }: { titel: string; uitleg?: string; children?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{titel}</h1>
        {uitleg && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-tekst-2">{uitleg}</p>}
      </div>
      {children}
    </header>
  );
}

export function Kaart({ titel, uitleg, children, className = "", actie }: {
  titel?: string; uitleg?: string; children: ReactNode; className?: string; actie?: ReactNode;
}) {
  return (
    <section className={`min-w-0 rounded-xl border border-paneel-rand bg-paneel p-5 sm:p-6 ${className}`}>
      {(titel || actie) && (
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {titel && <h2 className="text-base font-semibold text-white">{titel}</h2>}
            {uitleg && <p className="mt-1 text-sm text-tekst-3">{uitleg}</p>}
          </div>
          {actie && <div className="shrink-0">{actie}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Kleine link rechtsboven in een kaart, bv. "Alle events". */
export function KaartLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="text-sm text-tekst-3 transition hover:text-white">{children} →</Link>;
}

export function Kerncijfer({ label, waarde, toelichting, icoon: Icoon, children }: {
  label: string; waarde: ReactNode; toelichting?: ReactNode; icoon?: LucideIcon; children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-paneel-rand bg-paneel p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm text-tekst-2">
        {Icoon && <Icoon aria-hidden className="size-4 shrink-0 text-tekst-3" />}
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">{waarde}</div>
      {toelichting && <div className="mt-1 text-sm text-tekst-3">{toelichting}</div>}
      {children}
    </div>
  );
}

const BADGE_KLEUREN = {
  goed: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25",
  waarschuwing: "bg-orange-400/10 text-orange-300 ring-orange-400/25",
  fout: "bg-rose-400/10 text-rose-300 ring-rose-400/25",
  neutraal: "bg-slate-400/10 text-slate-300 ring-slate-400/20",
  goud: "bg-goud/10 text-goud-licht ring-goud/25",
};
const BADGE_STIP = {
  goed: "bg-emerald-400", waarschuwing: "bg-orange-400", fout: "bg-rose-400", neutraal: "bg-slate-400", goud: "bg-goud",
};
export type BadgeSoort = keyof typeof BADGE_KLEUREN;

/** Status altijd met tekst; het bolletje is extra, nooit de enige drager van betekenis. */
export function Badge({ soort = "neutraal", children }: { soort?: BadgeSoort; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${BADGE_KLEUREN[soort]}`}>
      <span aria-hidden className={`size-1.5 rounded-full ${BADGE_STIP[soort]}`} />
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
export function Tabel({ koppen, children, leeg, leegTekst = "Nog niets om te tonen." }: {
  koppen: string[]; children: ReactNode; leeg?: boolean; leegTekst?: string;
}) {
  if (leeg) return <LegeStaat>{leegTekst}</LegeStaat>;
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="tabel-stapel w-full text-left text-sm tabular-nums">
        <thead className="border-b border-paneel-rand text-xs text-tekst-3">
          <tr>
            {koppen.map((k, i) => (
              <th key={`${k}-${i}`} scope="col" className="whitespace-nowrap px-3 py-2.5 font-medium first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6">
                {k || <span className="sr-only">Acties</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-paneel-rand/70 [&_td]:px-3 [&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 sm:[&_td:first-child]:pl-6 sm:[&_td:last-child]:pr-6 [&_tr]:transition-colors [&_tr:hover]:bg-white/[0.02]">
          {metLabels(children, koppen)}
        </tbody>
      </table>
    </div>
  );
}

export function LegeStaat({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-paneel-rand px-4 py-6 text-center text-sm text-tekst-3">
      {children}
    </p>
  );
}

export function Melding({ soort, children }: { soort: "info" | "waarschuwing"; children: ReactNode }) {
  const [kleur, Icoon] = soort === "waarschuwing"
    ? ["border-orange-400/30 bg-orange-400/[0.07] text-orange-100", AlertTriangle]
    : ["border-sky-400/30 bg-sky-400/[0.07] text-sky-100", Info];
  return (
    <div role={soort === "waarschuwing" ? "alert" : "status"} className={`mb-6 flex gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed ${kleur}`}>
      <Icoon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
