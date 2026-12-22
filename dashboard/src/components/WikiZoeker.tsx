"use client";

import { Loader2, Search } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";

import { zoekOnderwerp } from "@/lib/acties-wiki";
import { aanvulling, SOORT_NAAM, zoekMetrics, type Onderwerp } from "@/lib/domein/onderwerp";

/**
 * Zoekbalk over de OSRS Wiki: bosses, skills, minigames en items. Bosses en skills staan er meteen,
 * de rest komt er even later bij. Wat je typt kun je ook zo gebruiken.
 */
export function WikiZoeker({ onKies, label, plaatshouder = "Zoek een boss, skill, minigame of item", alleenItems = false }: {
  onKies: (o: Onderwerp) => void; label: string; plaatshouder?: string; alleenItems?: boolean;
}) {
  const [zoek, setZoek] = useState("");
  const [gevonden, setGevonden] = useState<{ q: string; lijst: Onderwerp[] }>({ q: "", lijst: [] });
  const [actief, setActief] = useState(0);
  const [bezig, start] = useTransition();
  const nr = useRef(0);
  const q = zoek.trim();

  useEffect(() => {
    if (q.length < 2) return;
    const mijn = ++nr.current;
    const t = setTimeout(() => start(async () => {
      const lijst = await zoekOnderwerp(q).catch(() => []);
      if (mijn === nr.current && lijst.length) setGevonden({ q, lijst });
    }), 300);
    return () => clearTimeout(t);
  }, [q]);

  const alle = q.length < 2 ? [] : gevonden.q === q ? gevonden.lijst : zoekMetrics(q);
  const treffers = alleenItems ? alle.filter((t) => t.soort === "item") : alle;
  const eigen: Onderwerp[] = q.length >= 2 && !treffers.some((t) => t.naam.toLowerCase() === q.toLowerCase())
    ? [{ naam: q.slice(0, 80), soort: "eigen", metric: null, icoon: null }] : [];
  const rijen = [...treffers, ...eigen];
  const rest = aanvulling(zoek, treffers.map((t) => t.naam));
  const vulAan = () => { setZoek(zoek + rest); setActief(0); };
  const kies = (o: Onderwerp) => { onKies(o); setZoek(""); setActief(0); };

  return (
    <div>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-tekst-3" />
        {rest && (
          <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre border border-transparent pl-9 pr-16 text-[length:inherit]">
            <span className="invisible">{zoek}</span><span className="text-tekst-3">{rest}</span>
          </div>
        )}
        <input type="search" name="zoek-onderwerp" aria-label={label} placeholder={plaatshouder} autoComplete="off" className="veld !pl-9"
          value={zoek} onChange={(e) => { setZoek(e.target.value); setActief(0); }}
          onKeyDown={(e) => {
            const eind = e.currentTarget.selectionStart === null || e.currentTarget.selectionStart === zoek.length;
            if (rest && !e.shiftKey && (e.key === "Tab" || (e.key === "ArrowRight" && eind))) { e.preventDefault(); vulAan(); }
            if (e.key === "ArrowDown") { e.preventDefault(); setActief((a) => Math.min(a + 1, rijen.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActief((a) => Math.max(a - 1, 0)); }
            if (e.key === "Enter") { e.preventDefault(); if (rijen[actief]) kies(rijen[actief]); }
          }} />
        {bezig && <Loader2 aria-hidden className="absolute right-9 top-1/2 size-4 -translate-y-1/2 animate-spin text-tekst-3" />}
      </div>
      {rest && <p className="mt-1 text-hulp text-tekst-3">Tab vult aan.</p>}
      {rijen.length > 0 && (
        <ul className="mt-1 max-h-72 overflow-auto rounded-lg border border-paneel-rand p-1">
          {rijen.map((o, i) => (
            <li key={`${o.soort}-${o.naam}`}>
              <button type="button" onClick={() => kies(o)}
                className={`flex min-h-10 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-tekst/5 ${i === actief ? "bg-tekst/5" : ""}`}>
                {o.icoon
                  // eslint-disable-next-line @next/next/no-img-element -- klein wiki-icoon
                  ? <img src={o.icoon} alt="" loading="lazy" className="size-6 shrink-0 object-contain" /> : <span aria-hidden className="size-6 shrink-0" />}
                <span className="min-w-0 flex-1 truncate">{o.soort === "eigen" ? `“${o.naam}” gebruiken` : o.naam}</span>
                <span className="text-hulp text-tekst-3">{SOORT_NAAM[o.soort]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
