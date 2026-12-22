"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * De ledenkaart naast de lijst: op een breed scherm blijft de lijst staan, op een telefoon
 * ligt de kaart erover. Esc sluit, en bij openen gaat de focus naar de naam.
 */
export function LidPaneel({ titel, sluitHref, children }: { titel: string; sluitHref: string; children: ReactNode }) {
  const kop = useRef<HTMLHeadingElement>(null);
  const paneel = useRef<HTMLElement>(null);
  const router = useRouter();

  useEffect(() => { kop.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const bijToets = (e: KeyboardEvent) => {
      // Een bevestigingsvenster sluit zichzelf met Esc; dan blijft de kaart open.
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      // Esc in een menu of zoekveld buiten de kaart is niet voor de kaart bedoeld.
      if (e.target !== document.body && !paneel.current?.contains(e.target as Node)) return;
      if (paneel.current?.querySelector("form[data-gewijzigd]")
        && !window.confirm("Je hebt wijzigingen die nog niet zijn opgeslagen. Toch sluiten?")) return;
      router.replace(sluitHref, { scroll: false });
    };
    document.addEventListener("keydown", bijToets);
    return () => document.removeEventListener("keydown", bijToets);
  }, [router, sluitHref]);

  return (
    <aside ref={paneel} aria-label={`Ledenkaart van ${titel}`}
      className="min-w-0 bg-paneel p-5 max-lg:fixed max-lg:inset-0 max-lg:z-50 max-lg:overflow-y-auto lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:rounded-2xl lg:shadow-vlak">
      <div className="mb-4 flex items-start justify-between gap-3">
        <h2 ref={kop} tabIndex={-1} className="breed min-w-0 break-words text-2xl outline-none">{titel}</h2>
        <Link href={sluitHref} replace scroll={false} className="knop-ghost" aria-label="Ledenkaart sluiten">
          <X aria-hidden className="size-4" />
        </Link>
      </div>
      {children}
    </aside>
  );
}
