"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Paneel dat van rechts inschuift (op een telefoon schermvullend), bv. voor "Nieuw event".
 * Open via een link met een zoekparameter; sluiten (knop, Esc of naast klikken) gaat terug naar `sluitHref`.
 */
export function ZijPaneel({ titel, sluitHref, children, breed = false }: {
  titel: string; sluitHref: string; children: ReactNode;
  /** Breder paneel, bv. voor de ledenkaart. */
  breed?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const titelId = useId();

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const sluit = () => router.replace(sluitHref, { scroll: false });

  return (
    <dialog ref={ref} aria-labelledby={titelId} onClose={sluit}
      onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
      className={`ml-auto mr-0 h-dvh max-h-dvh w-full max-w-none border-l border-paneel-rand bg-paneel p-0 text-tekst shadow-2xl backdrop:bg-black/60 ${breed ? "sm:max-w-2xl" : "sm:max-w-md"}`}>
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-paneel-rand px-5 py-3">
          <h2 id={titelId} className="text-base font-semibold text-tekst">{titel}</h2>
          <button type="button" onClick={() => ref.current?.close()}
            className="grid size-11 place-items-center rounded-lg text-tekst-2 hover:bg-tekst/5 hover:text-tekst">
            <X aria-hidden className="size-5" /><span className="sr-only">Sluiten</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
      </div>
    </dialog>
  );
}
