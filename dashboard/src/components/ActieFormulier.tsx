"use client";

import { Loader2 } from "lucide-react";
import {
  startTransition, useActionState, useEffect, useId, useRef, useState, type FormEvent, type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";

import type { ActieResultaat } from "@/lib/actie-hulp";

type Actie = (vorige: ActieResultaat, fd: FormData) => Promise<ActieResultaat>;
type Variant = "primair" | "secundair" | "gevaar" | "ghost";

const STIJL: Record<Variant, string> = {
  primair: "knop-primair", secundair: "knop-secundair", gevaar: "knop-gevaar", ghost: "knop-ghost",
};

/**
 * Vraag vóór een actie die je niet kunt terugdraaien. `vraag` noemt wat er gebeurt ("Winterbingo verwijderen?"),
 * `uitleg` het gevolg, `ja` herhaalt de actie op de knop. `nee` is de veilige keuze en krijgt de focus.
 */
export type Bevestiging = { vraag: string; uitleg?: string; ja: string; nee?: string };

export function Knop({ children, variant = "primair", naam, waarde, uit, bevestig, klein }: {
  children: ReactNode; variant?: Variant; naam?: string; waarde?: string; uit?: boolean; bevestig?: Bevestiging;
  /** Compacte knop voor in tabellen (op een telefoon blijft hij 44 px hoog). */
  klein?: boolean;
}) {
  const stijl = `${STIJL[variant]}${klein ? " knop-klein" : ""}`;
  const { pending } = useFormStatus();
  const dialoog = useRef<HTMLDialogElement>(null);
  const titelId = useId();
  const uitlegId = useId();

  if (!bevestig) {
    return (
      <button type="submit" name={naam} value={waarde} disabled={pending || uit} aria-busy={pending || undefined} className={stijl}>
        {pending && <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />}
        {children}
      </button>
    );
  }

  // Native <dialog> met showModal(): focus blijft erin, Esc sluit, en de focus gaat daarna terug naar deze knop.
  return (
    <>
      <button type="button" disabled={pending || uit} className={stijl} aria-haspopup="dialog"
        onClick={() => dialoog.current?.showModal()}>
        {children}
      </button>
      <dialog ref={dialoog} aria-labelledby={titelId} aria-describedby={bevestig.uitleg ? uitlegId : undefined}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-paneel-rand bg-paneel-hoog p-6 text-left text-tekst shadow-2xl backdrop:bg-black/60"
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <h2 id={titelId} className="text-base font-semibold text-white">{bevestig.vraag}</h2>
        {bevestig.uitleg && <p id={uitlegId} className="mt-2 text-sm leading-relaxed text-tekst-2">{bevestig.uitleg}</p>}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" autoFocus className="knop-secundair" onClick={() => dialoog.current?.close()}>
            {bevestig.nee ?? "Niet doen"}
          </button>
          <button type="submit" name={naam} value={waarde} className={variant === "primair" ? "knop-primair" : "knop-gevaar-vol"}>
            {bevestig.ja}
          </button>
        </div>
      </dialog>
    </>
  );
}

/** Formulier dat een server action aanroept en het resultaat eronder toont. */
export function ActieFormulier({ actie, children, className = "", stil = false, bewaak = false }: {
  actie: Actie; children: ReactNode; className?: string;
  /** Alleen fouten tonen (bv. bij kleine knoppen in een raster). */
  stil?: boolean;
  /** Waarschuw bij weggaan met wijzigingen die nog niet zijn opgeslagen. */
  bewaak?: boolean;
}) {
  const [resultaat, verstuur, bezig] = useActionState(actie, null);
  const formulier = useRef<HTMLFormElement>(null);
  const meldingId = useId();
  const [gewijzigd, setGewijzigd] = useState(false);

  // Weggaan met niet-opgeslagen wijzigingen: de browser vraagt het bij sluiten/verversen,
  // en bij een klik op een link binnen het dashboard vragen we het zelf.
  useEffect(() => {
    if (!bewaak || !gewijzigd) return;
    const bijSluiten = (e: BeforeUnloadEvent) => e.preventDefault();
    const bijKlik = (e: MouseEvent) => {
      const link = (e.target as HTMLElement).closest("a[href]");
      if (!link || formulier.current?.contains(link)) return;
      if (!window.confirm("Je hebt wijzigingen die nog niet zijn opgeslagen. Toch weggaan?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", bijSluiten);
    document.addEventListener("click", bijKlik, true);
    return () => {
      window.removeEventListener("beforeunload", bijSluiten);
      document.removeEventListener("click", bijKlik, true);
    };
  }, [bewaak, gewijzigd]);

  // Fout bij een veld: markeer het veld, koppel de melding eraan en zet de focus erop.
  useEffect(() => {
    const form = formulier.current;
    if (!form) return;
    form.querySelectorAll("[data-veldfout]").forEach((el) => {
      el.removeAttribute("aria-invalid");
      el.removeAttribute("data-veldfout");
      const oud = el.getAttribute("data-oude-describedby");
      if (oud) el.setAttribute("aria-describedby", oud); else el.removeAttribute("aria-describedby");
      el.removeAttribute("data-oude-describedby");
    });
    if (!resultaat || resultaat.ok || !resultaat.veld) return;
    const veld = form.elements.namedItem(resultaat.veld);
    if (!(veld instanceof HTMLElement)) return;
    const oud = veld.getAttribute("aria-describedby");
    if (oud) veld.setAttribute("data-oude-describedby", oud);
    veld.setAttribute("aria-describedby", oud ? `${oud} ${meldingId}` : meldingId);
    veld.setAttribute("aria-invalid", "true");
    veld.setAttribute("data-veldfout", "");
    veld.focus();
  }, [resultaat, meldingId]);

  // Zelf versturen i.p.v. <form action>: React wist het formulier na een action, dan
  // ben je bij een foutmelding alles kwijt wat je had ingevuld.
  function opVersturen(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (bezig) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const fd = new FormData(e.currentTarget, submitter);
    // Mislukt het opslaan, dan zegt de foutmelding al dat er nog iets openstaat.
    setGewijzigd(false);
    e.currentTarget.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close());
    startTransition(() => verstuur(fd));
  }

  // Na een correctie verdwijnt de rode rand meteen, niet pas bij de volgende poging.
  function opInvoer(e: FormEvent<HTMLFormElement>) {
    const el = e.target as HTMLElement;
    if (el.hasAttribute("data-veldfout")) el.removeAttribute("aria-invalid");
    if (bewaak) setGewijzigd(true);
  }

  return (
    <form ref={formulier} onSubmit={opVersturen} onInput={opInvoer} aria-busy={bezig} className={className}>
      {children}
      {bewaak && gewijzigd && !bezig && (
        <p className="mt-3 flex items-center gap-2 text-hulp text-let-op">
          <span aria-hidden className="size-1.5 rounded-full bg-let-op" />Nog niet opgeslagen
        </p>
      )}
      {resultaat && !(stil && resultaat.ok) && !(bewaak && gewijzigd) && (
        <p id={meldingId} role={resultaat.ok ? "status" : "alert"}
          className={`${stil ? "mt-1 text-xs" : "mt-3 text-sm"} ${resultaat.ok ? "text-goed" : "text-fout"}`}>
          {resultaat.bericht}
        </p>
      )}
    </form>
  );
}
