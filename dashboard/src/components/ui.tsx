import type { LucideIcon } from "lucide-react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import Link from "next/link";
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

// Bouwstenen van het designsysteem. Kleuren en tekstniveaus staan als tokens in globals.css.

export function PaginaKop({ titel, uitleg, children }: { titel: string; uitleg?: string; children?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[1.75rem] sm:leading-[2.125rem]">{titel}</h1>
        {uitleg && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-tekst-2">{uitleg}</p>}
      </div>
      {children}
    </header>
  );
}

export function Kaart({ titel, uitleg, children, className = "", actie, id }: {
  titel?: string; uitleg?: string; children: ReactNode; className?: string; actie?: ReactNode; id?: string;
}) {
  return (
    <section id={id} className={`min-w-0 scroll-mt-20 rounded-xl border border-paneel-rand bg-paneel p-5 sm:p-6 ${className}`}>
      {(titel || actie) && (
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {titel && <h2 className="text-[0.9375rem] font-semibold text-white">{titel}</h2>}
            {uitleg && <p className="mt-1 text-hulp text-tekst-3">{uitleg}</p>}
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
  goed: "bg-goed/10 text-goed ring-goed/25",
  waarschuwing: "bg-let-op/10 text-let-op ring-let-op/25",
  fout: "bg-fout/10 text-fout ring-fout/25",
  neutraal: "bg-tekst-3/10 text-tekst-2 ring-tekst-3/20",
  info: "bg-info/10 text-info ring-info/25",
  goud: "bg-goud/10 text-goud-licht ring-goud/25",
};
const BADGE_STIP = {
  goed: "bg-goed", waarschuwing: "bg-let-op", fout: "bg-fout", neutraal: "bg-tekst-3", info: "bg-info", goud: "bg-goud",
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
        // Expliciete rollen: op een telefoon is de tabel display:block en verliest hij anders zijn tabelbetekenis.
        const extra = cel.props["data-label"] !== undefined ? { role: "cell" } : { role: "cell", "data-label": label };
        return cloneElement(cel as ReactElement<{ "data-label"?: string; role?: string }>, extra);
      });
      return cloneElement(knoop as ReactElement<MetKinderen & { role?: string }>, { role: "row" }, cellen);
    }
    // Fragmenten en andere wrappers: naar binnen kijken.
    return knoop.props.children !== undefined ? cloneElement(knoop, undefined, metLabels(knoop.props.children, koppen)) : knoop;
  });
}

/** Tabel die op brede schermen een gewone tabel is en op een telefoon per rij een kaartje wordt. */
/** Sorteerbare kolom: waar een klik heen gaat en of hij nu de sortering bepaalt. */
export type KolomSortering = { href: string; actief: "oplopend" | "aflopend" | null };

export function Tabel({ koppen, children, leeg, leegTekst = "Nog niets om te tonen.", sorteer }: {
  koppen: string[]; children: ReactNode; leeg?: boolean; leegTekst?: string;
  /** Per kop (zelfde tekst als in `koppen`) een link om op die kolom te sorteren. */
  sorteer?: Record<string, KolomSortering>;
}) {
  if (leeg) return <LegeStaat>{leegTekst}</LegeStaat>;
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table role="table" className="tabel-stapel w-full text-left text-sm tabular-nums">
        <thead role="rowgroup" className="border-b border-paneel-rand text-hulp text-tekst-3">
          <tr role="row">
            {koppen.map((k, i) => {
              const s = sorteer?.[k];
              return (
                <th key={`${k}-${i}`} scope="col" role="columnheader"
                  aria-sort={s?.actief === "oplopend" ? "ascending" : s?.actief === "aflopend" ? "descending" : undefined}
                  className="whitespace-nowrap px-3 py-2.5 font-medium first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6">
                  {s ? (
                    <Link href={s.href} scroll={false} className={`inline-flex items-center gap-1 hover:text-white ${s.actief ? "text-goud-licht" : ""}`}>
                      {k}
                      <span aria-hidden className="text-[0.625rem]">{s.actief === "oplopend" ? "▲" : s.actief === "aflopend" ? "▼" : "↕"}</span>
                    </Link>
                  ) : k || <span className="sr-only">Acties</span>}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-paneel-rand/70 [&_td]:px-3 [&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 sm:[&_td:first-child]:pl-6 sm:[&_td:last-child]:pr-6 [&_tr]:transition-colors [&_tr:hover]:bg-white/[0.02]">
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

const MELDING = {
  info: ["border-info/30 bg-info/[0.07]", "text-info", Info],
  waarschuwing: ["border-let-op/30 bg-let-op/[0.07]", "text-let-op", AlertTriangle],
  fout: ["border-fout/30 bg-fout/[0.07]", "text-fout", XCircle],
  goed: ["border-goed/30 bg-goed/[0.07]", "text-goed", CheckCircle2],
} as const;

/** Vaste melding bovenaan een pagina of kaart. Geen live-rol: hij staat er al bij het laden. */
export function Melding({ soort, children }: { soort: keyof typeof MELDING; children: ReactNode }) {
  const [vlak, kleur, Icoon] = MELDING[soort];
  return (
    <div className={`mb-6 flex gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed text-tekst ${vlak}`}>
      <Icoon aria-hidden className={`mt-0.5 size-4 shrink-0 ${kleur}`} />
      <div>{children}</div>
    </div>
  );
}

export type Tab = { sleutel: string; label: string; teller?: number };

/**
 * Tabbladen als links (`?tab=…`), zodat de terugknop, verversen en delen werken.
 * Het standaardtabblad krijgt geen parameter.
 */
export function Tabbladen({ tabs, actief, basis, extra = {}, label = "Onderdelen", standaard }: {
  tabs: Tab[]; actief: string; basis: string; extra?: Record<string, string>; label?: string;
  /** Tabblad zonder parameter in de link; standaard het eerste. */
  standaard?: string;
}) {
  const zonder = standaard ?? tabs[0].sleutel;
  return (
    <nav aria-label={label} className="-mx-4 mb-6 overflow-x-auto border-b border-paneel-rand px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1">
        {tabs.map((t) => {
          const params = new URLSearchParams(extra);
          if (t.sleutel !== zonder) params.set("tab", t.sleutel);
          const href = params.size ? `${basis}?${params}` : basis;
          const isActief = t.sleutel === actief;
          return (
            <li key={t.sleutel}>
              <Link href={href} aria-current={isActief ? "page" : undefined} scroll={false}
                className={`relative flex min-h-11 items-center gap-2 px-3 text-sm transition ${
                  isActief ? "font-medium text-white" : "text-tekst-2 hover:text-white"}`}>
                {t.label}
                {!!t.teller && (
                  <span className="rounded-full bg-goud/15 px-1.5 text-xs font-semibold text-goud-licht">
                    {t.teller}<span className="sr-only"> open</span>
                  </span>
                )}
                {isActief && <span aria-hidden className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-goud" />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Kies het actieve tabblad uit de zoekparameter; onbekend of leeg = het eerste. */
export function kiesTab(tabs: Tab[], waarde: string | undefined): string {
  return tabs.some((t) => t.sleutel === waarde) ? waarde! : tabs[0].sleutel;
}

/** Aan/uit-schakelaar: een checkbox met role="switch", zodat schermlezers "aan" of "uit" zeggen. */
export function Schakelaar({ naam, label, aan, uitleg }: { naam: string; label: string; aan: boolean; uitleg?: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 py-2">
      <span>
        <span className="text-sm text-tekst">{label}</span>
        {uitleg && <span className="block text-hulp text-tekst-3">{uitleg}</span>}
      </span>
      <span className="relative inline-flex shrink-0">
        <input type="checkbox" role="switch" name={naam} defaultChecked={aan} className="peer sr-only" />
        <span aria-hidden className="h-6 w-11 rounded-full border border-rand-veld bg-achtergrond transition
          peer-checked:border-goud peer-checked:bg-goud/90 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-goud" />
        <span aria-hidden className="pointer-events-none absolute left-1 top-1 size-4 rounded-full bg-tekst-3 transition
          peer-checked:translate-x-5 peer-checked:bg-black" />
      </span>
    </label>
  );
}

const PLEK_KLEUR: Record<number, string> = {
  1: "border-goud/60 bg-goud/15 text-goud-licht",
  2: "border-tekst-3/60 bg-tekst-3/15 text-tekst",
  3: "border-let-op/50 bg-let-op/10 text-let-op",
};

/** Plek in een ranglijst: een getal in een rondje, goud/zilver/brons voor de top 3. Geen emoji, zodat schermlezers "1e plek" zeggen. */
export function Plek({ positie }: { positie: number }) {
  return (
    <span className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums ${
      PLEK_KLEUR[positie] ?? "border-transparent text-tekst-3"}`}>
      <span aria-hidden>{positie}</span><span className="sr-only">{positie}e plek</span>
    </span>
  );
}
