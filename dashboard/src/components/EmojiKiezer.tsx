"use client";

import { SmilePlus } from "lucide-react";
import { useId, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";

import { Emoji } from "@/components/DiscordTekst";
import { eigenNaam, EMOJI_GROEPEN, VEELGEBRUIKT, zoekEmoji, type EmojiRij } from "@/lib/domein/emoji";

let geladen: Promise<EmojiRij[]> | null = null;
/** De volledige lijst (ruim 170 kB) pas ophalen als iemand een kiezer opent. */
export function laadEmojis(): Promise<EmojiRij[]> {
  geladen ??= import("@/lib/domein/emojis.json").then((m) => m.default as EmojiRij[])
    .catch((e) => { geladen = null; throw e; });
  return geladen;
}

function Raster({ titel, emojis, kies }: { titel: string; emojis: { emoji: string; naam: string }[]; kies: (e: string) => void }) {
  if (!emojis.length) return null;
  return (
    <section aria-label={titel}>
      <h3 className="mb-1 text-xs font-semibold text-tekst-2">{titel}</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))]">
        {emojis.map((e) => (
          <button key={e.emoji} type="button" title={e.naam} aria-label={e.naam} onClick={() => kies(e.emoji)}
            className="flex h-11 items-center justify-center rounded-lg hover:bg-white/10">
            <Emoji tekst={e.emoji} groot />
          </button>
        ))}
      </div>
    </section>
  );
}

/** Knop met een venster vol emoji: eigen server-emoji en alle gewone, met zoeken in het Nederlands. */
export function EmojiKiezer({ serverEmojis, onKies, children, className = "knop-secundair knop-klein", label = "Emoji invoegen" }: {
  serverEmojis: string[]; onKies: (emoji: string) => void; children?: ReactNode; className?: string; label?: string;
}) {
  const dialoog = useRef<HTMLDialogElement>(null);
  const titelId = useId();
  const [open, setOpen] = useState(false);
  const [zoek, setZoek] = useState("");
  const [groep, setGroep] = useState<number | "server" | "veel">("veel");
  const [lijst, setLijst] = useState<EmojiRij[] | null>(null);
  const [mislukt, setMislukt] = useState(false);

  async function openen() {
    setZoek("");
    setOpen(true);
    dialoog.current?.showModal();
    try {
      setLijst(await laadEmojis());
      setMislukt(false);
    } catch {
      setMislukt(true);
    }
  }
  function kies(emoji: string) {
    dialoog.current?.close();
    onKies(emoji);
  }

  const term = zoek.trim().replace(/:/g, "").toLowerCase();
  const gewoon = (rijen: EmojiRij[]) => rijen.map((r) => ({ emoji: r[0], naam: r[2] }));
  const eigen = serverEmojis.map((e) => ({ emoji: e, naam: `:${eigenNaam(e)}:` }));
  const gevondenEigen = term ? eigen.filter((e) => e.naam.toLowerCase().includes(term)) : [];
  const gevonden = term && lijst ? gewoon(zoekEmoji(zoek, lijst)) : [];
  const namen = new Map(lijst?.map((r) => [r[0], r[2]]));
  const tabs: { sleutel: typeof groep; label: string }[] = [
    { sleutel: "veel", label: "Veelgebruikt" },
    ...(eigen.length ? [{ sleutel: "server" as const, label: "Onze server" }] : []),
    ...EMOJI_GROEPEN.map((g) => ({ sleutel: g.groep, label: g.label })),
  ];

  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" aria-label={children ? label : undefined} title={label} onClick={openen}>
        {children ?? <><SmilePlus aria-hidden className="size-4" /> Emoji</>}
      </button>
      {/* React laat ook close en cancel doorlopen: zonder stop sluit een paneel eromheen mee en is je invoer weg.
          Zoeken in de kiezer is ook geen wijziging van het formulier eromheen. */}
      <dialog ref={dialoog} aria-labelledby={titelId} onClose={(e) => { e.stopPropagation(); setOpen(false); }} onCancel={(e) => e.stopPropagation()} onInput={(e) => e.stopPropagation()}
        className="m-auto w-[calc(100%-1rem)] max-w-lg rounded-xl border border-paneel-rand bg-paneel-hoog p-4 text-left text-tekst shadow-2xl backdrop:bg-black/60"
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        {open && (
          <div className="flex h-[min(32rem,75dvh)] flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 id={titelId} className="font-semibold text-white">Emoji kiezen</h2>
              <button type="button" className="knop-ghost knop-klein" onClick={() => dialoog.current?.close()}>Sluiten</button>
            </div>
            <input type="search" autoFocus className="veld" placeholder="Zoek, bv. feest, zwaard of :tada:" aria-label="Zoek een emoji"
              autoComplete="off" value={zoek} onChange={(e) => setZoek(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
            {!term && (
              <div className="flex shrink-0 gap-1 overflow-x-auto pb-1">
                {tabs.map((t) => (
                  <button key={t.sleutel} type="button" aria-pressed={groep === t.sleutel} onClick={() => setGroep(t.sleutel)}
                    className={`min-h-9 shrink-0 rounded-full border px-3 text-sm ${groep === t.sleutel ? "border-goud bg-goud/15 text-goud-licht" : "border-paneel-rand text-tekst-2 hover:text-white"}`}>
                    {t.label}
                  </button>
                ))}
              </div>
            )}
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
              {term ? (
                <>
                  <Raster titel="Onze server" emojis={gevondenEigen} kies={kies} />
                  <Raster titel="Gewone emoji" emojis={gevonden} kies={kies} />
                  {lijst && !gevonden.length && !gevondenEigen.length && <p className="text-sm text-tekst-2">Geen emoji gevonden voor “{zoek.trim()}”.</p>}
                </>
              ) : groep === "veel" ? (
                <Raster titel="Veelgebruikt" emojis={VEELGEBRUIKT.map((e) => ({ emoji: e, naam: namen.get(e) ?? e }))} kies={kies} />
              ) : groep === "server" ? (
                <Raster titel="Onze server" emojis={eigen} kies={kies} />
              ) : (
                <Raster titel={EMOJI_GROEPEN.find((g) => g.groep === groep)?.label ?? ""} emojis={gewoon((lijst ?? []).filter((r) => r[1] === groep))} kies={kies} />
              )}
              {!lijst && !mislukt && (term || typeof groep === "number") && <p role="status" className="text-sm text-tekst-2">Emoji laden…</p>}
              {mislukt && <p role="alert" className="text-sm text-fout">De emojilijst laden lukt niet. Sluit dit venster en probeer het opnieuw.</p>}
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}

/** Tekstvak met een emojiknop eronder. De emoji komt waar de cursor staat. Werkt met `value` én `defaultValue`. */
export function EmojiTekstveld({ serverEmojis, perRegel = false, ...veld }: ComponentPropsWithoutRef<"textarea"> & {
  serverEmojis: string[];
  /** Elke emoji op een eigen regel achteraan (voor de reacties). */
  perRegel?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [vol, setVol] = useState(false);

  function voegIn(emoji: string) {
    const el = ref.current;
    if (!el) return;
    const eind = el.value.length;
    const stuk = perRegel && el.value.trim() && !el.value.endsWith("\n") ? `\n${emoji}` : emoji;
    const [van, tot] = perRegel ? [eind, eind] : [el.selectionStart, el.selectionEnd];
    const past = el.maxLength < 0 || eind - (tot - van) + stuk.length <= el.maxLength;
    setVol(!past);
    if (past) {
      el.setRangeText(stuk, van, tot, "end");
      // React (onChange) en de bewaking van niet-opgeslagen wijzigingen luisteren naar dit event.
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    requestAnimationFrame(() => el.focus());
  }

  return (
    <>
      <textarea ref={ref} {...veld} />
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <EmojiKiezer serverEmojis={serverEmojis} onKies={voegIn} />
        {vol && <span role="alert" className="text-hulp text-fout">Deze emoji past er niet meer bij: het maximum aantal tekens is bereikt.</span>}
      </div>
    </>
  );
}
