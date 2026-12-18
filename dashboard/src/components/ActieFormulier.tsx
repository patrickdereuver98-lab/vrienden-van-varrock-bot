"use client";

import { startTransition, useActionState, type FormEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

import type { ActieResultaat } from "@/lib/actie-hulp";

type Actie = (vorige: ActieResultaat, fd: FormData) => Promise<ActieResultaat>;

export function Knop({ children, variant = "primair", naam, waarde, uit }: {
  children: ReactNode; variant?: "primair" | "secundair" | "gevaar"; naam?: string; waarde?: string; uit?: boolean;
}) {
  const { pending } = useFormStatus();
  const stijl = { primair: "knop-primair", secundair: "knop-secundair", gevaar: "knop-gevaar" }[variant];
  return (
    <button
      type="submit" name={naam} value={waarde} disabled={pending || uit}
      className={stijl}
    >
      {pending ? "Bezig…" : children}
    </button>
  );
}

/** Formulier dat een server action aanroept en het resultaat eronder toont. */
export function ActieFormulier({ actie, children, className = "", stil = false }: {
  actie: Actie; children: ReactNode; className?: string;
  /** Alleen fouten tonen (bv. bij kleine knoppen in een raster). */
  stil?: boolean;
}) {
  const [resultaat, verstuur, bezig] = useActionState(actie, null);
  // Zelf versturen i.p.v. <form action>: React wist het formulier na een action, dan
  // ben je bij een foutmelding alles kwijt wat je had ingevuld.
  function opVersturen(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (bezig) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const fd = new FormData(e.currentTarget, submitter);
    startTransition(() => verstuur(fd));
  }
  return (
    <form onSubmit={opVersturen} aria-busy={bezig} className={className}>
      {children}
      {resultaat && !(stil && resultaat.ok) && (
        <p role="status" className={`${stil ? "mt-1 text-xs" : "mt-3 text-sm"} ${resultaat.ok ? "text-emerald-300" : "text-rose-300"}`}>
          {resultaat.bericht}
        </p>
      )}
    </form>
  );
}
