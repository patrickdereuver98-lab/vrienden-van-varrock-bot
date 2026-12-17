"use client";

import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

import type { ActieResultaat } from "@/lib/acties";

type Actie = (vorige: ActieResultaat, fd: FormData) => Promise<ActieResultaat>;

export function Knop({ children, variant = "primair", naam, waarde, uit }: {
  children: ReactNode; variant?: "primair" | "secundair" | "gevaar"; naam?: string; waarde?: string; uit?: boolean;
}) {
  const { pending } = useFormStatus();
  const stijl = {
    primair: "bg-goud text-black hover:bg-goud-licht",
    secundair: "border border-paneel-rand text-slate-200 hover:border-goud hover:text-white",
    gevaar: "bg-rose-600 text-white hover:bg-rose-500",
  }[variant];
  return (
    <button
      type="submit" name={naam} value={waarde} disabled={pending || uit}
      className={`rounded-md px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${stijl}`}
    >
      {pending ? "Bezig…" : children}
    </button>
  );
}

/** Formulier dat een server action aanroept en het resultaat eronder toont. */
export function ActieFormulier({ actie, children, className = "" }: { actie: Actie; children: ReactNode; className?: string }) {
  const [resultaat, verstuur] = useActionState(actie, null);
  return (
    <form action={verstuur} className={className}>
      {children}
      {resultaat && (
        <p role="status" className={`mt-3 text-sm ${resultaat.ok ? "text-emerald-300" : "text-rose-300"}`}>
          {resultaat.bericht}
        </p>
      )}
    </form>
  );
}
