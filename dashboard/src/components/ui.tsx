import type { LucideIcon } from "lucide-react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { Children, cloneElement, isValidElement, type CSSProperties, type DragEvent, type ReactElement, type ReactNode } from "react";

import { KopTitel } from "@/components/KopTitel";
import { SchuifRij } from "@/components/SchuifRij";
import { SnelLink } from "@/components/SnelLink";
import { MIN_BREEDTE } from "@/lib/domein/kolommen";

// Bouwstenen van het designsysteem. Kleuren en tekstniveaus staan als tokens in globals.css.

/**
 * Wijnrode kop over de volle breedte (zie `.pagina` in globals.css). Hoort als eerste op elke pagina.
 * - Gewone pagina: de naam van het onderdeel met zijn tabbladen; `titel` hoort je via de schermlezer en de browsertab.
 * - Met `terug` (één event, één bingo): de eigen titel, met een link terug in plaats van de tabbladen.
 * `uitleg` staat alleen in beeld bij `terug`: dat zijn feiten (data, wachtwoord).
 */
export function PaginaKop({ titel, uitleg, terug, soort, tabs, children }: {
  titel: string; uitleg?: string; terug?: { href: string; label: string }; children?: ReactNode;
  /** Eventsoort: icoon voor de titel. */
  soort?: string;
  /** Weergaven van één ding (event of bingo), als links naast de titel. */
  tabs?: { href: string; label: string; actief: boolean; teller?: number }[];
}) {
  return (
    <header className="kopband op-kop mb-7 border-t border-white/10 bg-schild-donker text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-7 gap-y-3 px-4 py-3 sm:px-6 md:min-h-20 md:py-4 lg:px-10">
        <KopTitel titel={titel} terug={terug} feiten={terug ? uitleg : undefined} soort={soort} />
        {tabs && (
          <nav aria-label={`Onderdelen van ${titel}`} className="min-w-0 max-w-full md:self-end md:pb-0.5">
            <ul className="relative flex flex-wrap gap-1 rounded-xl bg-black/20 p-1">
              {tabs.map((t) => (
                <li key={t.href} className="shrink-0">
                  <SnelLink href={t.href} scroll={false} aria-current={t.actief ? "page" : undefined}
                    className={`flex min-h-10 items-center rounded-[0.5625rem] px-3.5 text-[0.9375rem] font-medium transition md:min-h-9 ${
                      t.actief ? "bg-white text-tekst" : "text-kop-tekst hover:text-white"}`}>
                    {t.label}{!!t.teller && <span className="ml-2 rounded-full bg-goud px-1.5 text-xs font-bold leading-[1.125rem] text-tekst">{t.teller}<span className="sr-only"> open</span></span>}
                  </SnelLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {children && <div className="flex flex-wrap items-center gap-3 md:ml-auto">{children}</div>}
      </div>
    </header>
  );
}

/**
 * Een blok op de pagina: wit vlak met rand en schaduw, de titel in een gekleurde strook bovenin.
 * `lijst`: rijen tot aan de rand; past het niet in een vaste hoogte, dan scrolt alleen de inhoud.
 */
export function Kaart({ titel, uitleg, children, className = "", actie, id, lijst = false }: {
  titel?: string; uitleg?: string; children: ReactNode; className?: string; actie?: ReactNode; id?: string; lijst?: boolean;
}) {
  return (
    <section id={id} className={`flex min-h-0 min-w-0 scroll-mt-20 flex-col rounded-2xl bg-paneel shadow-vlak ${className}`}>
      {(titel || actie) && (
        <div className="flex min-h-12 items-center justify-between gap-3 rounded-t-2xl border-b border-paneel-rand bg-kopstrook px-5 py-2.5">
          <div className="min-w-0">
            {titel && <h2 className="breed text-lg leading-6 text-tekst">{titel}</h2>}
            {uitleg && <p className="mt-0.5 text-hulp text-tekst-2">{uitleg}</p>}
          </div>
          {actie && <div className="shrink-0">{actie}</div>}
        </div>
      )}
      <div className={`min-w-0 flex-1 ${lijst ? "min-h-0 overflow-y-auto rounded-b-2xl" : "p-5 sm:p-6"}`}>{children}</div>
    </section>
  );
}

/** Kleine link rechtsboven in een kaart, bv. "Alle events". */
export function KaartLink({ href, children }: { href: string; children: ReactNode }) {
  return <SnelLink href={href} className="text-sm text-tekst-3 transition hover:text-tekst max-sm:-my-2 max-sm:flex max-sm:min-h-10 max-sm:items-center">{children} →</SnelLink>;
}

export function Kerncijfer({ label, waarde, toelichting, icoon: Icoon, children }: {
  label: string; waarde: ReactNode; toelichting?: ReactNode; icoon?: LucideIcon; children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-2xl bg-paneel p-4 shadow-vlak sm:p-5">
      <div className="flex items-center gap-2 text-sm text-tekst-2">
        {Icoon && <Icoon aria-hidden className="size-4 shrink-0 text-tekst-3" />}
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-2 breed text-2xl text-tekst sm:text-3xl">{waarde}</div>
      {toelichting && <div className="mt-1 text-sm text-tekst-3">{toelichting}</div>}
      {children}
    </div>
  );
}

const BADGE_KLEUREN = {
  goed: "bg-goed-zacht text-goed",
  waarschuwing: "bg-let-op-zacht text-let-op",
  fout: "bg-fout-zacht text-fout",
  neutraal: "bg-paneel-rand text-tekst-2",
  info: "bg-info-zacht text-info",
  goud: "bg-goud-zacht text-goud-diep",
};
const BADGE_STIP = {
  goed: "bg-goed", waarschuwing: "bg-let-op", fout: "bg-fout", neutraal: "bg-tekst-3", info: "bg-info", goud: "bg-goud",
};
export type BadgeSoort = keyof typeof BADGE_KLEUREN;

/** Status altijd met tekst; het bolletje is extra, nooit de enige drager van betekenis. */
export function Badge({ soort = "neutraal", children }: { soort?: BadgeSoort; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${BADGE_KLEUREN[soort]}`}>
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
export type KolomSortering = {
  href: string; actief: "oplopend" | "aflopend" | null;
  /** Sorteren in de browser in plaats van de link te volgen (alleen vanuit een clientcomponent). */
  kies?: () => void;
};

export function Tabel({ koppen, children, leeg, leegTekst = "Nog niets om te tonen.", sorteer, compact, kort, filters, indeling }: {
  koppen: string[]; children: ReactNode; leeg?: boolean; leegTekst?: string;
  /** Per kop (zelfde tekst als in `koppen`) een link om op die kolom te sorteren. */
  sorteer?: Record<string, KolomSortering>;
  /** Op een telefoon één regel per rij met alleen de eerste kolom, Rank en Dagen. */
  compact?: boolean;
  /** Op een telefoon twee regels per rij in plaats van een regel per kolom (zie globals.css). */
  kort?: "log" | "podium" | "fame";
  /** Zoekveld per kolom, in de volgorde van `koppen`. Op een telefoon (geen kopregel) niet zichtbaar. */
  filters?: ReactNode[];
  /** Zelf in te delen: koppen verslepen en de breedte aanpassen. */
  indeling?: Indeelbaar;
}) {
  const vast = indeling && koppen.every((k) => indeling.breedtes[k]) ? indeling.breedtes : undefined;
  // Met zoekvelden blijft de tabel staan, anders kun je een te strenge zoekterm niet meer weghalen.
  if (leeg && !filters) return <LegeStaat>{leegTekst}</LegeStaat>;
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table role="table" className={`tabel-stapel w-full text-left text-sm tabular-nums${compact ? " tabel-compact" : ""}${vast ? " tabel-vast" : ""}${kort ? ` tabel-kort tabel-${kort}` : ""}`}
        style={vast && { "--tabelbreedte": `${koppen.reduce((som, k) => som + vast[k]!, 0)}px` } as CSSProperties}>
        <thead role="rowgroup" className="border-b border-paneel-rand text-hulp text-tekst-3">
          <tr role="row">
            {koppen.map((k, i) => {
              const s = sorteer?.[k];
              return (
                <th key={`${k}-${i}`} scope="col" role="columnheader" style={vast && { width: vast[k] }}
                  data-kop={k} {...(indeling && sleep(indeling, k))}
                  aria-sort={s?.actief === "oplopend" ? "ascending" : s?.actief === "aflopend" ? "descending" : undefined}
                  className="relative whitespace-nowrap px-3 py-2.5 font-medium first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6">
                  {s ? (
                    <SnelLink href={s.href} draggable={false} scroll={false} prefetch={s.kies ? false : undefined}
                      onClick={s.kies && ((e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); s.kies!(); })} className={`inline-flex items-center gap-1 hover:text-tekst ${s.actief ? "text-merk" : ""}`}>
                      {k}
                      <span aria-hidden className="text-[0.625rem]">{s.actief === "oplopend" ? "▲" : s.actief === "aflopend" ? "▼" : "↕"}</span>
                    </SnelLink>
                  ) : k || <span className="sr-only">Acties</span>}
                  {indeling && <BreedteGreep kop={k} indeling={indeling} />}
                </th>
              );
            })}
          </tr>
          {filters && (
            <tr role="row">
              {koppen.map((k, i) => <td key={`${k}-${i}`} role="cell" className="px-3 pb-3 align-top font-normal first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6">{filters[i]}</td>)}
            </tr>
          )}
        </thead>
        <tbody role="rowgroup" className="divide-y divide-paneel-rand/70 [&_td]:px-3 [&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 sm:[&_td:first-child]:pl-6 sm:[&_td:last-child]:pr-6 [&_tr]:transition-colors [&_tr:hover]:bg-tekst/5">
          {metLabels(children, koppen)}
        </tbody>
      </table>
      {leeg && <LegeStaat>{leegTekst}</LegeStaat>}
    </div>
  );
}

export type Indeelbaar = {
  /** Per kop de breedte in pixels; pas met een breedte voor elke kop staat de tabel vast. */
  breedtes: Record<string, number | undefined>;
  onBreedtes: (breedtes: Record<string, number>) => void;
  onVerplaats: (van: string, naar: string) => void;
};

const SLEEPTYPE = "text/x-kolom";

function sleep(indeling: Indeelbaar, kop: string) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => { e.dataTransfer.setData(SLEEPTYPE, kop); e.dataTransfer.effectAllowed = "move" as const; },
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(SLEEPTYPE)) e.preventDefault(); },
    onDrop: (e: DragEvent) => { e.preventDefault(); indeling.onVerplaats(e.dataTransfer.getData(SLEEPTYPE), kop); },
  };
}

/** Sleeprand rechts van een kop. Bij de eerste keer worden alle kolommen op hun huidige breedte vastgezet. */
function BreedteGreep({ kop, indeling }: { kop: string; indeling: Indeelbaar }) {
  const meet = (greep: HTMLElement) => {
    const koppen = [...greep.closest("tr")!.querySelectorAll<HTMLElement>("th")];
    return Object.fromEntries(koppen.map((th) => [th.dataset.kop!, th.offsetWidth]));
  };
  return (
    <span role="separator" aria-orientation="vertical" aria-label={`Breedte van ${kop}`} tabIndex={0}
      className="absolute inset-y-1 right-0 w-2 cursor-col-resize touch-none border-r-2 border-transparent hover:border-merk focus-visible:border-merk"
      onPointerDown={(e) => {
        e.preventDefault(); // anders begint de browser de kolom te verslepen
        const greep = e.currentTarget;
        const begin = meet(greep);
        const startX = e.clientX;
        greep.setPointerCapture(e.pointerId);
        const beweeg = (m: globalThis.PointerEvent) =>
          indeling.onBreedtes({ ...begin, [kop]: Math.min(800, Math.max(MIN_BREEDTE, begin[kop] + m.clientX - startX)) });
        const klaar = () => { greep.removeEventListener("pointermove", beweeg); greep.removeEventListener("lostpointercapture", klaar); };
        greep.addEventListener("pointermove", beweeg);
        greep.addEventListener("lostpointercapture", klaar);
      }}
      onKeyDown={(e) => {
        const stap = e.key === "ArrowLeft" ? -16 : e.key === "ArrowRight" ? 16 : 0;
        if (!stap) return;
        e.preventDefault();
        const nu = meet(e.currentTarget);
        indeling.onBreedtes({ ...nu, [kop]: Math.min(800, Math.max(MIN_BREEDTE, nu[kop] + stap)) });
      }} />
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
  info: ["border-info/20 bg-info-zacht", "text-info", Info],
  waarschuwing: ["border-let-op/20 bg-let-op-zacht", "text-let-op", AlertTriangle],
  fout: ["border-fout/20 bg-fout-zacht", "text-fout", XCircle],
  goed: ["border-goed/20 bg-goed-zacht", "text-goed", CheckCircle2],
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
 * Weergaven binnen een pagina, als links (`?tab=…`), zodat de terugknop, verversen en delen werken.
 * Het standaardtabblad krijgt geen parameter.
 */
export function Tabbladen({ tabs, actief, basis, extra = {}, label = "Onderdelen", standaard }: {
  tabs: Tab[]; actief: string; basis: string; extra?: Record<string, string>; label?: string;
  /** Tabblad zonder parameter in de link; standaard het eerste. */
  standaard?: string;
}) {
  const zonder = standaard ?? tabs[0].sleutel;
  return (
    <nav aria-label={label} className="mb-6">
      <SchuifRij className="-mx-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-2">
        {tabs.map((t) => {
          const params = new URLSearchParams(extra);
          if (t.sleutel !== zonder) params.set("tab", t.sleutel);
          const href = params.size ? `${basis}?${params}` : basis;
          const isActief = t.sleutel === actief;
          return (
            <li key={t.sleutel}>
              <SnelLink href={href} aria-current={isActief ? "page" : undefined} scroll={false}
                className={`flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-medium shadow-vlak transition sm:min-h-9 ${
                  isActief ? "bg-tekst text-white" : "bg-paneel text-tekst hover:text-merk"}`}>
                {t.label}
                {!!t.teller && (
                  <span className="rounded-full bg-goud px-1.5 text-xs font-bold leading-[1.125rem] text-tekst">
                    {t.teller}<span className="sr-only"> open</span>
                  </span>
                )}
              </SnelLink>
            </li>
          );
        })}
      </ul>
      </SchuifRij>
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
          peer-checked:border-merk peer-checked:bg-goud/90 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-merk" />
        <span aria-hidden className="pointer-events-none absolute left-1 top-1 size-4 rounded-full bg-tekst-3 transition
          peer-checked:translate-x-5 peer-checked:bg-white" />
      </span>
    </label>
  );
}

const PLEK_KLEUR: Record<number, string> = {
  1: "border-transparent bg-goud text-tekst",
  2: "border-transparent bg-zilver text-tekst",
  3: "border-transparent bg-brons text-tekst",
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
