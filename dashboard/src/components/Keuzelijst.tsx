"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, type SelectHTMLAttributes, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & { children: ReactNode };
type Regel = { index: number; tekst: string; groep: string };

/** Klassen die over plek en breedte gaan horen op het omhulsel, de rest op het veld zelf. */
const PLEK = /^(\w+:)?(-?m[trblxy]?-|w-|min-w-|max-w-|flex-|shrink|grow)/;

const plat = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * Een <select> waarin je kunt typen om te zoeken. De echte select blijft (onzichtbaar) bestaan,
 * zodat formulieren, `onChange` en terugzetten werken als bij een gewone keuzelijst.
 */
export function Keuzelijst({ children, className = "", id, "aria-label": ariaLabel, disabled, ...rest }: Props) {
  const select = useRef<HTMLSelectElement>(null);
  const invoer = useRef<HTMLInputElement>(null);
  const lijst = useRef<HTMLUListElement>(null);
  const lijstId = useId();
  const [gekozen, setGekozen] = useState("");
  const [zoek, setZoek] = useState<string | null>(null); // null = niet aan het typen
  const [regels, setRegels] = useState<Regel[]>([]);
  const [actief, setActief] = useState(0);
  const [open, setOpen] = useState(false);

  const lees = () => setGekozen(select.current?.selectedOptions[0]?.text ?? "");
  useLayoutEffect(lees);
  useEffect(() => {
    const form = select.current?.form;
    const naReset = () => setTimeout(lees);
    form?.addEventListener("reset", naReset);
    return () => form?.removeEventListener("reset", naReset);
  }, []);

  const q = plat(zoek ?? "").trim();
  const treffers = q ? regels.filter((r) => plat(`${r.tekst} ${r.groep}`).includes(q)) : regels;

  function toon() {
    const s = select.current;
    if (!s || disabled || open) return;
    const alles = [...s.options].filter((o) => !o.disabled).map((o) => ({
      index: o.index, tekst: o.text,
      groep: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : "",
    }));
    setRegels(alles);
    setActief(Math.max(0, alles.findIndex((r) => r.index === s.selectedIndex)));
    setOpen(true);
  }
  function sluit() {
    setOpen(false);
    setZoek(null);
  }
  function kies(r: Regel) {
    const s = select.current!;
    sluit();
    if (s.selectedIndex === r.index) return;
    s.selectedIndex = r.index;
    invoer.current?.removeAttribute("aria-invalid");
    s.dispatchEvent(new Event("input", { bubbles: true }));
    s.dispatchEvent(new Event("change", { bubbles: true }));
    lees();
  }

  // In de bovenste laag (popover), zodat tabellen en zijpanelen de lijst niet afknippen.
  useLayoutEffect(() => {
    const ul = lijst.current;
    const veld = invoer.current;
    if (!open || !ul || !veld) return;
    ul.showPopover?.();
    const plaats = () => {
      const r = veld.getBoundingClientRect();
      const onder = window.innerHeight - r.bottom - 8;
      const boven = onder < 200 && r.top > onder;
      const breedte = Math.max(r.width, 220);
      Object.assign(ul.style, {
        left: `${Math.max(8, Math.min(r.left, window.innerWidth - breedte - 8))}px`,
        width: `${breedte}px`,
        top: boven ? "auto" : `${r.bottom + 4}px`,
        bottom: boven ? `${window.innerHeight - r.top + 4}px` : "auto",
        maxHeight: `${Math.min(288, boven ? r.top - 8 : onder)}px`,
      });
    };
    plaats();
    window.addEventListener("scroll", plaats, true);
    window.addEventListener("resize", plaats);
    return () => {
      window.removeEventListener("scroll", plaats, true);
      window.removeEventListener("resize", plaats);
    };
  }, [open]);
  useEffect(() => {
    if (open) lijst.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, actief]);

  const klassen = className.split(/\s+/).filter(Boolean);
  const plek = klassen.filter((k) => PLEK.test(k));
  const veld = klassen.filter((k) => !PLEK.test(k));
  const auto = plek.some((k) => /(^|:)w-auto$/.test(k));
  if (!plek.some((k) => /^w-/.test(k))) plek.push("w-full");

  return (
    <span className={`relative inline-block align-middle ${plek.join(" ")}`}>
      <input ref={invoer} id={id} type="text" role="combobox" aria-expanded={open} aria-controls={lijstId}
        aria-label={ariaLabel} aria-autocomplete="list" autoComplete="off" spellCheck={false} disabled={disabled}
        data-zoek="" data-veld={rest.name} className={`${veld.join(" ")} w-full cursor-pointer !pr-8 focus:cursor-text`}
        // Bij w-auto bepaalt de langste keuze de breedte.
        size={auto ? Math.max(6, gekozen.length) : undefined}
        value={zoek ?? gekozen} placeholder={gekozen}
        onFocus={(e) => { e.currentTarget.select(); toon(); }}
        onClick={toon}
        onBlur={sluit}
        onInput={(e) => e.stopPropagation()}
        onChange={(e) => { e.stopPropagation(); toon(); setZoek(e.target.value); setActief(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) return toon();
            setActief((a) => Math.max(0, Math.min(treffers.length - 1, a + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter" && open) {
            e.preventDefault();
            if (treffers[actief]) kies(treffers[actief]);
          } else if (e.key === "Tab" && open && q && treffers[actief]) {
            kies(treffers[actief]);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            sluit();
          }
        }} />
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-tekst-3" />
      <select key={String(rest.defaultValue ?? "")} ref={select} {...rest} disabled={disabled} tabIndex={-1} aria-hidden
        className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0">
        {children}
      </select>
      {open && (
        <ul ref={lijst} id={lijstId} role="listbox" popover="manual"
          className="fixed m-0 overflow-auto rounded-lg border border-paneel-rand bg-paneel p-1 text-left text-sm font-normal text-tekst shadow-xl"
          // Klikken in de lijst mag het veld niet verlaten.
          onMouseDown={(e) => e.preventDefault()}>
          {treffers.map((r, i) => (
            <li key={r.index} role="presentation">
              {r.groep && r.groep !== treffers[i - 1]?.groep && (
                <p className="px-2 pb-1 pt-2 text-xs font-semibold text-tekst-3">{r.groep}</p>
              )}
              <button type="button" role="option" aria-selected={i === actief} tabIndex={-1} onClick={(e) => { e.preventDefault(); kies(r); }}
                className={`flex min-h-10 w-full items-center rounded px-2 text-left hover:bg-tekst/5 sm:min-h-9 ${i === actief ? "bg-tekst/5" : ""}`}>
                {r.tekst}
              </button>
            </li>
          ))}
          {!treffers.length && <li className="px-2 py-2 text-tekst-3">Niets gevonden</li>}
        </ul>
      )}
    </span>
  );
}
