"use client";

import { Loader2, Plus, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import { droptabel, zoekItems, type DropTreffer, type ItemTreffer } from "@/lib/acties-wiki";
import { tegelRegels, voegTegelsToe, type Samenvoegen } from "@/lib/domein/wiki";

type Gekozen = { naam: string; icoon: string | null };

function Icoon({ url, naam }: { url: string | null; naam: string }) {
  const [kapot, setKapot] = useState(false);
  if (!url || kapot) return <span aria-hidden className="size-7 shrink-0 rounded bg-black/30" />;
  // eslint-disable-next-line @next/next/no-img-element -- klein wiki-icoon, geen optimalisatie nodig
  return <img src={url} alt="" title={naam} loading="lazy" onError={() => setKapot(true)}
    className="size-7 shrink-0 object-contain [image-rendering:pixelated]" />;
}

/**
 * Hulp boven de tegel-editor: zoek items op de OSRS Wiki of laad de droptabel van een boss,
 * kies er een of meer, en zet ze als tegels in het tekstvak (op de eerste vrije plekken).
 * Opslaan gaat daarna gewoon met "Tegels opslaan".
 */
export function ItemZoeker({ tekstvakId, grootte, bosses }: {
  tekstvakId: string; grootte: number; bosses: { waarde: string; label: string }[];
}) {
  const id = useId();
  const [modus, setModus] = useState<"zoek" | "boss">("zoek");
  const [zoek, setZoek] = useState("");
  const [gevonden, setTreffers] = useState<ItemTreffer[]>([]);
  const [actief, setActief] = useState(0);
  const [open, setOpen] = useState(false);
  const [boss, setBoss] = useState("");
  const [drops, setDrops] = useState<{ pagina: string; lijst: DropTreffer[] } | null>(null);
  const [alleDrops, setAlleDrops] = useState(false);
  const [gekozen, setGekozen] = useState<Gekozen[]>([]);
  const [aantal, setAantal] = useState(1);
  const [titel, setTitel] = useState("");
  const [melding, setMelding] = useState<{ ok: boolean; tekst: string } | null>(null);
  const [bezig, start] = useTransition();
  const volgnummer = useRef(0);

  useEffect(() => {
    const q = zoek.trim();
    if (q.length < 2) return;
    const nr = ++volgnummer.current;
    const t = setTimeout(() => start(async () => {
      const res = await zoekItems(q);
      if (nr !== volgnummer.current) return; // er is al verder getypt
      setTreffers(res.items);
      setActief(0);
      setOpen(true);
      setMelding(res.fout ? { ok: false, tekst: res.fout } : null);
    }), 250);
    return () => clearTimeout(t);
  }, [zoek]);

  const kies = (item: Gekozen) => {
    setGekozen((g) => (g.some((x) => x.naam === item.naam) ? g.filter((x) => x.naam !== item.naam) : [...g, item]));
  };

  const laadBoss = () => start(async () => {
    const res = await droptabel(boss);
    setMelding(res.fout ? { ok: false, tekst: res.fout } : null);
    setDrops(res.drops.length ? { pagina: res.pagina, lijst: res.drops } : null);
    if (res.drops.length) {
      setGekozen((g) => [...g, ...res.drops.filter((d) => d.uniek && !g.some((x) => x.naam === d.naam))
        .map((d) => ({ naam: d.naam, icoon: d.icoon }))]);
    }
  });

  const voegToe = (soort: Samenvoegen) => {
    const vak = document.getElementById(tekstvakId) as HTMLTextAreaElement | null;
    if (!vak || !gekozen.length) return;
    const regels = tegelRegels(gekozen.map((g) => g.naam), soort, aantal, titel);
    const uit = voegTegelsToe(vak.value, regels, grootte);
    vak.value = uit.tekst;
    vak.dispatchEvent(new Event("input", { bubbles: true }));
    if (!uit.plekken.length) {
      setMelding({ ok: false, tekst: "De kaart is al vol. Haal eerst een tegel weg in het tekstvak." });
      return;
    }
    const plek = uit.plekken.length === 1 ? `plek ${uit.plekken[0]}` : `plekken ${uit.plekken.join(", ")}`;
    setMelding({
      ok: !uit.over.length,
      tekst: `${uit.plekken.length === 1 ? "Tegel" : `${uit.plekken.length} tegels`} op ${plek} gezet.${uit.over.length ? ` ${uit.over.length} paste${uit.over.length === 1 ? "" : "n"} niet meer.` : ""} Druk op Tegels opslaan om te bewaren.`,
    });
    setGekozen([]);
    setTitel("");
    setAantal(1);
  };

  const treffers = zoek.trim().length >= 2 ? gevonden : [];
  const zichtbareDrops = drops ? drops.lijst.filter((d) => alleDrops || d.uniek) : [];
  const lijstId = `${id}-lijst`;

  return (
    <div className="mb-4 rounded-lg border border-paneel-rand bg-black/15 p-3">
      <div role="tablist" aria-label="Items kiezen" className="mb-3 flex gap-1 text-sm">
        {([["zoek", "Item zoeken"], ["boss", "Droptabel van een boss"]] as const).map(([m, label]) => (
          <button key={m} type="button" role="tab" aria-selected={modus === m} onClick={() => setModus(m)}
            className={`rounded-full px-3 py-1 ${modus === m ? "bg-goud/15 text-goud-licht" : "text-tekst-2 hover:text-white"}`}>
            {label}
          </button>
        ))}
      </div>

      {modus === "zoek" ? (
        <div className="relative">
          <label htmlFor={`${id}-zoek`} className="sr-only">Zoek een item op de OSRS Wiki</label>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-tekst-3" />
          <input id={`${id}-zoek`} type="search" value={zoek} autoComplete="off" placeholder="Zoek een item, bv. tanzanite fang"
            role="combobox" aria-expanded={open && treffers.length > 0} aria-controls={lijstId}
            aria-activedescendant={open && treffers[actief] ? `${id}-optie-${actief}` : undefined}
            onChange={(e) => setZoek(e.target.value)} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActief((a) => Math.min(a + 1, treffers.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActief((a) => Math.max(a - 1, 0)); }
              else if (e.key === "Enter") {
                e.preventDefault(); // nooit het tegelformulier versturen
                if (treffers[actief]) kies(treffers[actief]);
              } else if (e.key === "Escape") setOpen(false);
            }}
            className="veld pl-9" />
          {bezig && <Loader2 aria-hidden className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-tekst-3" />}
          {open && treffers.length > 0 && (
            <ul id={lijstId} role="listbox" aria-label="Gevonden items"
              className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-paneel-rand bg-paneel-hoog py-1 shadow-xl">
              {treffers.map((t, i) => {
                const al = gekozen.some((g) => g.naam === t.naam);
                return (
                  <li key={t.naam} id={`${id}-optie-${i}`} role="option" aria-selected={i === actief}
                    onMouseDown={(e) => { e.preventDefault(); kies(t); }} onMouseEnter={() => setActief(i)}
                    className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm ${i === actief ? "bg-white/5 text-white" : "text-tekst"}`}>
                    <Icoon url={t.icoon} naam={t.naam} />
                    <span className="flex-1">{t.naam}</span>
                    {t.bron === "drop" && <span className="text-hulp text-tekst-3">drop</span>}
                    {al && <span className="text-hulp text-goed">gekozen</span>}
                  </li>
                );
              })}
            </ul>
          )}
          {zoek.trim().length >= 2 && !bezig && open && !treffers.length && (
            <p className="mt-1 text-hulp text-tekst-3">Niets gevonden. Staat het item niet in de lijst, typ het dan zelf in het tekstvak.</p>
          )}
        </div>
      ) : (
        <div>
          <div className="flex flex-wrap gap-2">
            <label htmlFor={`${id}-boss`} className="sr-only">Boss of wikipagina</label>
            <input id={`${id}-boss`} list={`${id}-bosses`} value={boss} onChange={(e) => setBoss(e.target.value)}
              placeholder="Boss, bv. zulrah of Vorkath" className="veld min-w-0 flex-1"
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (boss.trim()) laadBoss(); } }} />
            <datalist id={`${id}-bosses`}>
              {bosses.map((b) => <option key={b.waarde} value={b.label} />)}
            </datalist>
            <button type="button" className="knop-secundair" disabled={!boss.trim() || bezig} onClick={laadBoss}>
              {bezig ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}Drops laden
            </button>
          </div>
          {drops && (
            <div className="mt-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-hulp text-tekst-3">
                <span>{drops.pagina}: {drops.lijst.filter((d) => d.uniek).length} uniques (1/100 of zeldzamer, en pets) staan al aangevinkt.</span>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={alleDrops} onChange={(e) => setAlleDrops(e.target.checked)} className="size-4 accent-[var(--color-goud)]" />
                  Ook gewone drops
                </label>
              </div>
              <ul className="grid max-h-72 gap-1 overflow-auto sm:grid-cols-2">
                {zichtbareDrops.map((d) => {
                  const al = gekozen.some((g) => g.naam === d.naam);
                  return (
                    <li key={d.naam}>
                      <label className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm ${al ? "bg-goud/10 text-white" : "text-tekst hover:bg-white/5"}`}>
                        <input type="checkbox" checked={al} onChange={() => kies(d)} className="size-4 accent-[var(--color-goud)]" />
                        <Icoon url={d.icoon} naam={d.naam} />
                        <span className="flex-1">{d.naam}</span>
                        <span className="text-hulp tabular-nums text-tekst-3">{d.zeldzaamheid}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {gekozen.length > 0 && (
        <div className="mt-3 border-t border-paneel-rand pt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-white">Gekozen ({gekozen.length})</span>
            <button type="button" onClick={() => setGekozen([])} className="text-hulp text-tekst-3 hover:text-white">Alles weghalen</button>
          </div>
          <ul className="mb-3 flex flex-wrap gap-1.5">
            {gekozen.map((g) => (
              <li key={g.naam} className="flex items-center gap-1.5 rounded-full border border-paneel-rand bg-paneel-hoog py-0.5 pl-1 pr-2 text-sm">
                <Icoon url={g.icoon} naam={g.naam} />
                {g.naam}
                <button type="button" onClick={() => kies(g)} aria-label={`${g.naam} weghalen`} className="text-tekst-3 hover:text-white">
                  <X aria-hidden className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
          <div className="mb-3 grid gap-2 sm:grid-cols-[6rem_minmax(0,1fr)]">
            <div><label className="label" htmlFor={`${id}-aantal`}>Aantal</label>
              <input id={`${id}-aantal`} type="number" min={1} max={1000} value={aantal}
                onChange={(e) => setAantal(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))} className="veld" /></div>
            <div><label className="label" htmlFor={`${id}-titel`}>Titel bij één tegel (optioneel)</label>
              <input id={`${id}-titel`} value={titel} maxLength={60} onChange={(e) => setTitel(e.target.value)}
                placeholder="bv. Zulrah-unique" className="veld" /></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="knop-primair" onClick={() => voegToe("los")}>
              <Plus aria-hidden className="size-4" />{gekozen.length === 1 ? "Als tegel toevoegen" : `Als ${gekozen.length} losse tegels`}
            </button>
            {gekozen.length > 1 && (
              <>
                <button type="button" className="knop-secundair" onClick={() => voegToe("een")}>Eén tegel: een van deze</button>
                <button type="button" className="knop-secundair" onClick={() => voegToe("alle")}>Eén tegel: allemaal nodig</button>
              </>
            )}
          </div>
        </div>
      )}

      {melding && (
        <p role="status" className={`mt-2 text-hulp ${melding.ok ? "text-goed" : "text-let-op"}`}>{melding.tekst}</p>
      )}
    </div>
  );
}
