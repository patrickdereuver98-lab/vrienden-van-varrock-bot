"use client";

import { Loader2 } from "lucide-react";
import {
  startTransition, useActionState, useEffect, useId, useRef, useState, type FormEvent, type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";
import { unstable_rethrow } from "next/navigation";

import { brengInBeeld } from "@/components/Stappen";
import type { ActieResultaat } from "@/lib/actie-hulp";
import { GEWIJZIGD } from "@/lib/domein/gewijzigd";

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

export function Knop({ children, variant = "primair", naam, waarde, uit, bevestig, klein, stijl: eigenStijl, titel }: {
  children: ReactNode; variant?: Variant; naam?: string; waarde?: string; uit?: boolean; bevestig?: Bevestiging;
  /** Compacte knop voor in tabellen (op een telefoon blijft hij 44 px hoog). */
  klein?: boolean;
  /** Eigen klassen in plaats van die van `variant` (bv. een tegel op de bingokaart). */
  stijl?: string; titel?: string;
}) {
  const stijl = eigenStijl ?? `${STIJL[variant]}${klein ? " knop-klein" : ""}`;
  const { pending } = useFormStatus();
  const dialoog = useRef<HTMLDialogElement>(null);
  const titelId = useId();
  const uitlegId = useId();

  if (!bevestig) {
    return (
      <button type="submit" name={naam} value={waarde} disabled={pending || uit} aria-busy={pending || undefined} className={stijl} title={titel}>
        {pending && <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />}
        {children}
      </button>
    );
  }

  // Native <dialog> met showModal(): focus blijft erin, Esc sluit, en de focus gaat daarna terug naar deze knop.
  return (
    <>
      <button type="button" disabled={pending || uit} className={stijl} title={titel} aria-haspopup="dialog"
        onClick={(e) => {
          // Eerst de verplichte velden: achter een open venster kan de browser ze niet aanwijzen.
          const form = e.currentTarget.form;
          const mis = form && velden(form).find((v) => !v.checkValidity());
          if (mis) {
            brengInBeeld(mis, () => mis.reportValidity());
            return;
          }
          dialoog.current?.showModal();
        }}>
        {children}
      </button>
      <dialog ref={dialoog} aria-labelledby={titelId} aria-describedby={bevestig.uitleg ? uitlegId : undefined}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-paneel-rand bg-paneel-hoog p-6 text-left text-tekst shadow-2xl backdrop:bg-black/60"
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <h2 id={titelId} className="text-base font-semibold text-tekst">{bevestig.vraag}</h2>
        {bevestig.uitleg && <p id={uitlegId} className="mt-2 text-sm leading-relaxed text-tekst-2">{bevestig.uitleg}</p>}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" autoFocus className="knop-secundair" onClick={() => dialoog.current?.close()}>
            {bevestig.nee ?? "Niet doen"}
          </button>
          <button type="submit" name={naam} value={waarde} disabled={pending || uit} className={variant === "primair" ? "knop-primair" : "knop-gevaar-vol"}>
            {bevestig.ja}
          </button>
        </div>
      </dialog>
    </>
  );
}

type Veld = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const velden = (form: HTMLFormElement) => [...form.elements].filter((el): el is Veld =>
  (el instanceof HTMLInputElement && el.type !== "hidden" && !("zoek" in el.dataset)) || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement);

/** De optie die bij "ongedaan maken" terugkomt: de standaard, anders de eerste. */
const standaardOptie = (el: HTMLSelectElement) => [...el.options].find((o) => o.defaultSelected) ?? el.options[0];

/** De velden die afwijken van wat er opgeslagen is. */
function gewijzigdeVelden(form: HTMLFormElement): Veld[] {
  return velden(form).filter((el) => {
    if (el instanceof HTMLSelectElement) return el.value !== standaardOptie(el)?.value;
    if (el instanceof HTMLInputElement && el.type === "checkbox") return el.checked !== el.defaultChecked;
    return el.value !== el.defaultValue;
  });
}
const telWijzigingen = (form: HTMLFormElement) => gewijzigdeVelden(form).length;

/**
 * Onthoud wat er nu in de gewijzigde velden staat; de functies maken dat later de uitgangswaarde.
 * De andere velden volgen de server: daar kan een collega intussen iets hebben aangepast.
 */
function nieuweUitgangswaarden(form: HTMLFormElement): (() => void)[] {
  return gewijzigdeVelden(form).map((el) => {
    if (el instanceof HTMLSelectElement) {
      const gekozen = el.value;
      return () => [...el.options].forEach((o) => { o.defaultSelected = o.value === gekozen; });
    }
    if (el instanceof HTMLInputElement && el.type === "checkbox") {
      const aan = el.checked;
      return () => { el.defaultChecked = aan; };
    }
    const waarde = el.value;
    return () => { el.defaultValue = waarde; };
  });
}

/**
 * Weggaan met niet-opgeslagen wijzigingen: de browser vraagt het bij sluiten/verversen,
 * en bij een klik op een link binnen het dashboard vragen we het zelf.
 */
export function useWegWaarschuwing(actief: boolean) {
  useEffect(() => {
    if (!actief) return;
    const bijSluiten = (e: BeforeUnloadEvent) => e.preventDefault();
    const bijKlik = (e: MouseEvent) => {
      const link = (e.target as HTMLElement).closest("a[href]");
      // Ook een link binnen een formulier (in de uitleg) gaat weg van de pagina.
      if (!link || link.getAttribute("target") === "_blank") return;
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
  }, [actief]);
}

/** Formulier dat een server action aanroept en het resultaat eronder toont. */
export function ActieFormulier({ actie, children, className = "", stil = false, bewaak = false, balk = false, leegNaOk = false, id }: {
  actie: Actie; children: ReactNode; className?: string;
  /** Alleen fouten tonen (bv. bij kleine knoppen in een raster). */
  stil?: boolean;
  /** Waarschuw bij weggaan met wijzigingen die nog niet zijn opgeslagen. */
  bewaak?: boolean;
  /** Eén bewaarbalk onderaan zodra er iets gewijzigd is; het formulier heeft dan zelf geen knop. */
  balk?: boolean;
  /** Na een geslaagde actie de velden leegmaken, zodat nog een klik niet hetzelfde nog eens doet. */
  leegNaOk?: boolean;
  /** Voor velden buiten het formulier (`form={id}`). */
  id?: string;
}) {
  const [resultaat, verstuur, bezig] = useActionState(async (vorige: ActieResultaat, fd: FormData): Promise<ActieResultaat> => {
    try {
      return await actie(vorige, fd);
    } catch (e) {
      unstable_rethrow(e); // doorsturen naar een andere pagina is geen fout
      // Anders vervangt de foutpagina het hele scherm, met alles wat je had ingevuld.
      return { ok: false, bericht: "Geen verbinding, of het dashboard is net bijgewerkt. Je tekst staat er nog. Probeer het opnieuw, of ververs de pagina." };
    }
  }, null);
  const formulier = useRef<HTMLFormElement>(null);
  const meldingId = useId();
  // Aantal gewijzigde velden (zonder balk tellen we niet: dan is het 0 of 1).
  const [aantal, setAantal] = useState(0);
  const gewijzigd = aantal > 0;
  const bewaakt = bewaak || balk;
  // Wat er bij het versturen in de velden stond; na een geslaagde opslag is dat de nieuwe uitgangswaarde.
  const verstuurd = useRef<(() => void)[]>([]);
  // Na "ongedaan maken" hoort de melding van de mislukte poging er niet meer bij.
  const [vergeten, setVergeten] = useState<ActieResultaat>(null);
  const melding = resultaat === vergeten ? null : resultaat;
  // Mislukt het versturen, dan staat alles er nog en is het nog steeds niet opgeslagen.
  const open = bewaakt && (gewijzigd || !!(melding && !melding.ok));

  useEffect(() => {
    const form = formulier.current;
    if (!balk || !form || !resultaat) return;
    if (resultaat.ok) {
      verstuurd.current.forEach((zet) => zet());
      // Niets meer open: laat elk veld weer meelopen met wat de server stuurt.
      if (!telWijzigingen(form)) form.reset();
    }
    verstuurd.current = [];
    setAantal(telWijzigingen(form));
  }, [balk, resultaat]);

  useEffect(() => {
    if (leegNaOk && resultaat?.ok) formulier.current?.reset();
  }, [leegNaOk, resultaat]);

  // De laatst verstuurde gegevens, voor "Toch doen" na een vraag van de server.
  const laatste = useRef<FormData | null>(null);
  function alsnog() {
    const fd = laatste.current;
    if (!fd || bezig) return;
    fd.set("bevestigd", "ja");
    if (balk && formulier.current) verstuurd.current = nieuweUitgangswaarden(formulier.current);
    startTransition(() => verstuur(fd));
  }

  useWegWaarschuwing(open);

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
    if (!resultaat || resultaat.ok) return;
    // Zonder veld staat de melding onderaan het formulier: zorg dat je haar ziet.
    if (!resultaat.veld) {
      document.getElementById(meldingId)?.scrollIntoView({ block: "nearest" });
      return;
    }
    // Een samengesteld veld (datum en tijd) wijst met `data-veld` aan welk invoerveld zichtbaar is.
    const opNaam = form.elements.namedItem(resultaat.veld);
    const veld = form.querySelector(`[data-veld="${CSS.escape(resultaat.veld)}"]`)
      ?? (opNaam instanceof RadioNodeList ? opNaam[0] : opNaam); // meer velden met dezelfde naam: de eerste
    if (!(veld instanceof HTMLElement)) return;
    const oud = veld.getAttribute("aria-describedby");
    if (oud) veld.setAttribute("data-oude-describedby", oud);
    veld.setAttribute("aria-describedby", oud ? `${oud} ${meldingId}` : meldingId);
    veld.setAttribute("aria-invalid", "true");
    veld.setAttribute("data-veldfout", "");
    brengInBeeld(veld, () => veld.focus());
  }, [resultaat, meldingId]);

  // Zelf versturen i.p.v. <form action>: React wist het formulier na een action, dan
  // ben je bij een foutmelding alles kwijt wat je had ingevuld.
  function opVersturen(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (bezig) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    // Enter in een tekstveld "klikt" de eerste verzendknop, ook die in een gesloten bevestigingsvenster.
    // Dan eerst vragen in plaats van meteen doen.
    const venster = submitter?.closest("dialog");
    if (venster && !venster.open) {
      venster.showModal();
      return;
    }
    const fd = new FormData(e.currentTarget, submitter);
    // Een collega kan intussen iets anders hebben aangepast: de server schrijft alleen deze velden.
    if (balk) fd.set(GEWIJZIGD, JSON.stringify(gewijzigdeVelden(e.currentTarget).map((el) => el.name).filter(Boolean)));
    laatste.current = fd;
    // Mislukt het opslaan, dan zegt de foutmelding al dat er nog iets openstaat.
    setAantal(0);
    if (balk) verstuurd.current = nieuweUitgangswaarden(e.currentTarget);
    e.currentTarget.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close());
    startTransition(() => verstuur(fd));
  }

  // Na een correctie verdwijnt de rode rand meteen, niet pas bij de volgende poging.
  function opInvoer(e: FormEvent<HTMLFormElement>) {
    const el = e.target as HTMLElement;
    if (el.hasAttribute("data-veldfout")) el.removeAttribute("aria-invalid");
    // "Toch doen" verstuurt wat er stond, dus na een wijziging klopt die knop niet meer.
    if (resultaat?.toch) setVergeten(resultaat);
    if (balk) setAantal(telWijzigingen(e.currentTarget));
    else if (bewaak) setAantal(1);
  }

  return (
    <form ref={formulier} id={id} onSubmit={opVersturen} onInput={opInvoer} aria-busy={bezig} className={className}
      data-gewijzigd={open ? "" : undefined}>
      {children}
      {bewaak && !balk && gewijzigd && !bezig && (
        <p className="mt-3 flex items-center gap-2 text-hulp text-let-op">
          <span aria-hidden className="size-1.5 rounded-full bg-let-op" />Nog niet opgeslagen
        </p>
      )}
      {melding && !(stil && melding.ok) && !(bewaakt && gewijzigd) && !(balk && bezig) && (
        <p id={meldingId} role={melding.ok ? "status" : "alert"}
          className={`${stil ? "mt-1 text-xs" : "mt-3 text-sm"} ${melding.ok ? "text-goed" : "text-fout"}`}>
          {melding.bericht}
        </p>
      )}
      {melding?.toch && !bezig && !(balk && gewijzigd) && (
        <button type="button" className="knop-secundair knop-klein mt-2" onClick={alsnog}>{melding.toch}</button>
      )}
      {balk && (gewijzigd || bezig) && (
        <div className="sticky bottom-3 z-10 mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-tekst py-3 pl-5 pr-3 text-white shadow-xl">
          <div className="mr-auto text-sm">
            <p className="font-semibold" role="status">
              {bezig ? "Bewaren…" : `${aantal} ${aantal === 1 ? "wijziging" : "wijzigingen"} nog niet bewaard`}
            </p>
            {/* Mislukt het bewaren, dan staat de reden hier: onder het formulier zie je hem niet. */}
            {!bezig && melding && !melding.ok && <p id={meldingId} role="alert" className="whitespace-pre-line text-goud">{melding.bericht}</p>}
          </div>
          <button type="button" disabled={bezig} className="min-h-11 rounded-lg px-3 text-sm font-semibold hover:bg-white/10 sm:min-h-10"
            onClick={() => {
              formulier.current?.reset();
              formulier.current?.querySelectorAll("[data-veldfout]").forEach((el) => el.removeAttribute("aria-invalid"));
              setAantal(0);
              setVergeten(resultaat);
            }}>
            Ongedaan maken
          </button>
          {melding?.toch && !bezig ? (
            <button type="button" className="knop knop-goud" onClick={alsnog}>{melding.toch}</button>
          ) : (
            <button type="submit" disabled={bezig} className="knop knop-goud">
              {bezig && <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />}
              Bewaren
            </button>
          )}
        </div>
      )}
    </form>
  );
}
