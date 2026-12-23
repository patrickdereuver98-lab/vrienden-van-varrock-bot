"use client";

import {
  CalendarDays, FileText, Grid3x3, Loader2, MessageSquareText, Plus, Search, SquareArrowOutUpRight, User, type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import { zoekOveral } from "@/lib/acties-zoek";
import { vasteTreffers, type ZoekSoort, type ZoekTreffer } from "@/lib/domein/snelzoek";

const ICOON: Record<ZoekSoort, LucideIcon> = {
  pagina: SquareArrowOutUpRight, actie: Plus, lid: User, event: CalendarDays, bingo: Grid3x3, template: FileText,
  tekst: MessageSquareText,
};
const KOP: Record<ZoekSoort, string> = {
  actie: "Acties", pagina: "Pagina's", lid: "Leden", event: "Events", bingo: "Bingo's", template: "Templates", tekst: "Teksten",
};

const OPEN_EVENT = "vvv:zoeken";

/** Knop die het zoekvenster opent (in de bovenbalk; `compact` = alleen een vergrootglas). */
export function ZoekKnop({ compact = false }: { compact?: boolean }) {
  const open = () => window.dispatchEvent(new Event(OPEN_EVENT));
  return compact ? (
    <button type="button" onClick={open} aria-label="Zoeken (Ctrl+K)"
      className="grid size-10 place-items-center rounded-lg text-kop-tekst hover:bg-black/20 hover:text-white">
      <Search aria-hidden className="size-5" />
    </button>
  ) : (
    <button type="button" onClick={open}
      className="flex min-h-10 w-full min-w-56 items-center gap-2 rounded-lg bg-black/20 px-3 text-sm text-kop-tekst hover:bg-black/30 hover:text-white">
      <Search aria-hidden className="size-4" />
      <span className="flex-1 text-left">Zoeken…</span>
      <kbd className="rounded border border-white/20 px-1.5 font-sans text-[0.6875rem]">Ctrl K</kbd>
    </button>
  );
}

/** "Lid zoeken" in een paginakop: hetzelfde zoekvenster. */
export function LidZoekKnop() {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))} className="knop-secundair">
      <Search aria-hidden className="size-4" /> Lid zoeken
    </button>
  );
}

/**
 * Zoeken door het hele dashboard: Ctrl+K (of ⌘K) of een ZoekKnop. Pagina's en acties direct,
 * leden (ook oude namen en Discord-naam), events, bingo's, templates en teksten via de server.
 * Staat één keer op de pagina.
 */
export function Zoekpalet({ eigenaar = false }: { eigenaar?: boolean }) {
  const router = useRouter();
  const dialoog = useRef<HTMLDialogElement>(null);
  const veld = useRef<HTMLInputElement>(null);
  const lijstId = useId();
  const [invoer, setInvoer] = useState("");
  const [server, setServer] = useState<{ voor: string; treffers: ZoekTreffer[] }>({ voor: "", treffers: [] });
  const [actief, setActief] = useState(0);
  const [laden, start] = useTransition();

  const open = () => {
    dialoog.current?.showModal();
    requestAnimationFrame(() => veld.current?.select());
  };

  useEffect(() => {
    const toets = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialoog.current?.open) dialoog.current.close(); else open();
      }
    };
    window.addEventListener("keydown", toets);
    window.addEventListener(OPEN_EVENT, open);
    return () => { window.removeEventListener("keydown", toets); window.removeEventListener(OPEN_EVENT, open); };
  }, []);

  useEffect(() => {
    const q = invoer.trim();
    if (q.length < 2) return;
    let actueel = true; // een traag antwoord op een oudere zoekopdracht telt niet meer
    const t = setTimeout(() => start(async () => {
      try {
        const treffers = await zoekOveral(q);
        if (actueel) setServer({ voor: q, treffers });
      } catch {
        if (actueel) setServer({ voor: q, treffers: [] });
      }
    }), 200);
    return () => { actueel = false; clearTimeout(t); };
  }, [invoer]);

  const q = invoer.trim();
  const vast = q ? vasteTreffers(q, 6, eigenaar) : vasteTreffers("nieuw", 5, eigenaar);
  const treffers = [...vast, ...(q.length >= 2 && server.voor === q ? server.treffers : [])];
  const gekozen = Math.min(actief, Math.max(0, treffers.length - 1));

  const ga = (t: ZoekTreffer) => {
    dialoog.current?.close();
    setInvoer("");
    router.push(t.href);
  };

  const opToets = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActief((gekozen + 1) % Math.max(1, treffers.length)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActief((gekozen - 1 + treffers.length) % Math.max(1, treffers.length)); }
    else if (e.key === "Enter" && treffers[gekozen]) { e.preventDefault(); ga(treffers[gekozen]); }
  };

  return (
    <>
      <dialog ref={dialoog} aria-label="Zoeken in het dashboard"
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        className="mx-auto mt-[10vh] w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-xl border border-paneel-rand bg-paneel-hoog p-0 text-tekst shadow-2xl backdrop:bg-black/60">
        <div className="flex items-center gap-2 border-b border-paneel-rand px-4">
          <Search aria-hidden className="size-4 shrink-0 text-tekst-3" />
          <input ref={veld} value={invoer} onChange={(e) => { setInvoer(e.target.value); setActief(0); }} onKeyDown={opToets}
            placeholder="Zoek een lid, event, bingo, pagina of actie" aria-label="Zoeken" autoComplete="off"
            role="combobox" aria-expanded={treffers.length > 0} aria-controls={lijstId}
            aria-activedescendant={treffers[gekozen] ? `${lijstId}-${gekozen}` : undefined}
            className="min-h-12 flex-1 bg-transparent text-base text-tekst outline-none placeholder:text-tekst-3" />
          {laden && <Loader2 aria-hidden className="size-4 animate-spin text-tekst-3" />}
        </div>
        <ul id={lijstId} role="listbox" className="max-h-[60vh] overflow-y-auto p-1">
          {treffers.map((t, i) => {
            const Icoon = ICOON[t.soort];
            const nieuweKop = i === 0 || KOP[treffers[i - 1].soort] !== KOP[t.soort];
            return (
              <li key={`${t.soort}-${t.href}-${i}`} role="presentation">
                {nieuweKop && <div className="px-3 pb-1 pt-2 text-xs font-medium text-tekst-3">{KOP[t.soort]}</div>}
                <div id={`${lijstId}-${i}`} role="option" aria-selected={i === gekozen}
                  onMouseMove={() => setActief(i)} onClick={() => ga(t)}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm ${i === gekozen ? "bg-tekst/5 text-tekst" : "text-tekst-2"}`}>
                  <Icoon aria-hidden className="size-4 shrink-0 text-goud-diep" />
                  <span className="min-w-0 flex-1 truncate">{t.titel}</span>
                  {t.uitleg && <span className="shrink-0 truncate text-hulp text-tekst-3">{t.uitleg}</span>}
                </div>
              </li>
            );
          })}
          {q.length >= 2 && !laden && server.voor === q && !treffers.length && (
            <li className="px-3 py-6 text-center text-sm text-tekst-3">Niets gevonden voor “{q}”.</li>
          )}
        </ul>
        <p className="border-t border-paneel-rand px-4 py-2 text-hulp text-tekst-3">↑↓ kiezen · Enter openen · Esc sluiten</p>
      </dialog>
    </>
  );
}
