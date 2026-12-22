"use client";

import Link from "next/link";
import { Schrijfveld } from "@/components/Schrijfveld";
import { DROP_STARTTEKST } from "@/lib/domein/veldtekst";
import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { WikiZoeker } from "@/components/WikiZoeker";
import { EmojiTekstveld } from "@/components/EmojiKiezer";
import { DUUR_DROP, PeriodeVelden } from "@/components/PeriodeVelden";
import { Schakelaar } from "@/components/ui";
import { bewerkDrop, maakDropEvent } from "@/lib/acties-drop";
import type { EventTemplate } from "@/lib/data";
import { PLACEHOLDERS, gpTekst, regelsUit } from "@/lib/domein/drop";
import { plusDagen, utcNaarLokaalVeld, vandaagLokaal } from "@/lib/domein/tijd";

/** Eerstvolgende moment met deze klok-tijd (vandaag, of morgen als het al geweest is). */
function eerstvolgende(uurMinuut: string | null, standaard: string): string {
  const tijd = /^\d{2}:\d{2}$/.test(uurMinuut ?? "") ? uurMinuut! : standaard;
  const vandaag = vandaagLokaal();
  const nu = utcNaarLokaalVeld(new Date());
  const kandidaat = `${vandaag}T${tijd}`;
  return kandidaat > nu ? kandidaat : `${plusDagen(vandaag, 1)}T${tijd}`;
}

type Periode = { start: string; eind: string };

/** Start en einde uit de template: eerstvolgende starttijd, einde dezelfde dag of de dag erna. */
export function templatePeriode(t: EventTemplate | null): Periode {
  const start = eerstvolgende(t?.start_tijd ?? null, "20:30");
  const eindTijd = /^\d{2}:\d{2}$/.test(t?.eind_tijd ?? "") ? t!.eind_tijd! : "21:30";
  return { start, eind: `${eindTijd > start.slice(11) ? start.slice(0, 10) : plusDagen(start.slice(0, 10), 1)}T${eindTijd}` };
}

/**
 * Drop-event plannen (bv. Barrows). Kies bovenin een template; alle velden blijven aan te passen.
 * De bot plaatst op de starttijd het startbericht en het eisenbericht met de live stand.
 */
export function DropEventFormulier({ templates, gekozen, basisHref, serverEmojis, titel, onTitel, periode, onPeriode, bewerk, items, standaardKanaal = "" }: {
  serverEmojis: string[];
  templates: EventTemplate[]; gekozen: EventTemplate | null; basisHref: string;
  /** Bij nieuw: wat al op de pagina is ingevuld; null = neem de template. */
  titel?: string | null; onTitel?: (titel: string) => void;
  periode?: Periode | null; onPeriode?: (periode: Periode) => void;
  /** Bestaand drop-event aanpassen; `gekozen` bevat dan de huidige waarden. */
  bewerk?: { id: string; actief: boolean };
  /** "Haal dit item": de items die al gekozen zijn. */
  items?: string[];
  standaardKanaal?: string;
}) {
  const [nieuwWachtwoord] = useState(() => `vvv-${Math.random().toString(36).slice(2, 6)}`);
  const t = gekozen;
  const regels = regelsUit(t?.regels);
  const tijden = periode ?? templatePeriode(t);
  const sleutel = t?.id ?? "leeg";
  // De itemlijst hoort bij de gekozen template: een andere template begint weer met zijn eigen items.
  const [getypt, setGetypt] = useState<{ sleutel: string; tekst: string } | null>(null);
  const lijst = getypt?.sleutel === sleutel ? getypt.tekst : (items ?? regels.items).join("\n");
  const zetLijst = (tekst: string) => setGetypt({ sleutel, tekst });
  return (
    <div className="space-y-4">
      {templates.length > 0 && (
        <nav aria-label="Templates" className="flex flex-wrap gap-2">
          {templates.map((x) => (
            <Link key={x.id} href={`${basisHref}&template=${x.id}`} scroll={false} replace
              aria-current={x.id === t?.id ? "true" : undefined}
              className={`rounded-full border px-3 py-1.5 text-sm ${x.id === t?.id ? "border-merk bg-goud-zacht text-merk" : "border-paneel-rand text-tekst-2 hover:text-tekst"}`}>
              {x.naam}
            </Link>
          ))}
          <Link href={`${basisHref}&template=leeg`} scroll={false} replace
            className={`rounded-full border px-3 py-1.5 text-sm ${!t ? "border-merk bg-goud-zacht text-merk" : "border-paneel-rand text-tekst-2 hover:text-tekst"}`}>
            Leeg beginnen
          </Link>
        </nav>
      )}
      <ActieFormulier key={sleutel} actie={bewerk ? bewerkDrop : maakDropEvent} className="space-y-4" bewaak={!!bewerk}>
        {bewerk && <input type="hidden" name="id" value={bewerk.id} />}
        <div>
          <label className="label" htmlFor="drop-titel">Titel</label>
          <input id="drop-titel" name="titel" required maxLength={90} placeholder="bv. Barrows-event" className="veld"
            {...(onTitel ? { value: titel ?? t?.titel ?? "", onChange: (e) => onTitel(e.target.value) } : { defaultValue: t?.titel ?? "" })} />
        </div>
        {bewerk?.actief ? (
          <div>
            <input type="hidden" name="start" value={tijden.start} />
            <label className="label" htmlFor="drop-eind">Einde (NL-tijd)</label>
            <input id="drop-eind" name="eind" type="datetime-local" required defaultValue={tijden.eind} className="veld" />
          </div>
        ) : (
          <PeriodeVelden gestuurd={!!onPeriode} start={tijden.start} eind={tijden.eind} duren={DUUR_DROP} idVoorvoegsel="drop-"
            onWissel={onPeriode && ((start, eind) => onPeriode({ start, eind }))} />
        )}
        <div>
          <label className="label" htmlFor="items">Items die meetellen (één per regel)</label>
          <textarea id="items" name="items" required rows={6} value={lijst} onChange={(e) => zetLijst(e.target.value)} className="veld font-mono text-sm" />
          <div className="mt-2">
            <WikiZoeker label="Item zoeken" plaatshouder="Zoek een item om toe te voegen" alleenItems
              onKies={(o) => { if (!lijst.split("\n").includes(o.naam)) zetLijst([lijst.trim(), o.naam].filter(Boolean).join("\n")); }} />
          </div>
        </div>
        <Schrijfveld id="tekst_start" name="tekst_start" label="Startbericht" required rows={7} serverEmojis={serverEmojis}
          begin={t?.teksten?.start || DROP_STARTTEKST}
          hulp="Precies deze tekst komt op de starttijd in Discord. {wachtwoord}, {kanaal}, {start} en {einde} vult de bot in."
          stijl="Neem woorden tussen accolades, zoals {wachtwoord} en {kanaal}, letterlijk over en verzin er geen nieuwe bij."
          vraag={() => ({
            soort_event: "Drop-event",
            titel: (document.getElementById("drop-titel") as HTMLInputElement | null)?.value ?? "",
            wanneer: tijden.start, einde: tijden.eind,
            prijzen: (document.getElementById("pot") as HTMLInputElement | null)?.value ?? "",
            feiten: [`Items die meetellen: ${lijst.split("\n").filter(Boolean).join(", ")}`,
              "Inleveren in: {kanaal}", "Wachtwoord op de screenshot: {wachtwoord}"],
            behoud: ["{wachtwoord}", "{kanaal}"],
          })} />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="pot">Prijzenpot (optioneel)</label>
            <input id="pot" name="pot" defaultValue={regels.pot_gp ? gpTekst(regels.pot_gp) : ""} placeholder="bv. 20m" className="veld" />
          </div>
          <div>
            <label className="label" htmlFor="hoofdprijs">Hoofdprijs</label>
            <input id="hoofdprijs" name="hoofdprijs" defaultValue={regels.hoofdprijs_gp ? gpTekst(regels.hoofdprijs_gp) : ""} placeholder="bv. 5m (leeg = geen)" className="veld" />
          </div>
        </div>
        <p className="-mt-2 text-hulp text-tekst-3">
          De pot wordt verdeeld naar het aantal items (naar beneden afgerond op 10k). De hoofdprijs gaat naar wie de meeste items heeft;
          bij gelijkspel wint de laagste totale GE-waarde.
        </p>
        {!bewerk && !!standaardKanaal && !t?.inlever_kanaal_id && (
          <p className="text-hulp text-tekst-2">Inleveren gaat in het eventkanaal: elke afbeelding daar telt tijdens het event als inzending. Een ander kanaal kies je bij Meer opties.</p>
        )}
        <details open={!!bewerk || !standaardKanaal} className="rounded-lg border border-paneel-rand px-3 py-1">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Meer opties: wachtwoord, kanaal en eisenbericht</summary>
          <div className="space-y-4 pb-3 pt-2">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="wachtwoord">Wachtwoord</label>
            <input id="wachtwoord" name="wachtwoord" required maxLength={40} defaultValue={t?.wachtwoord ?? nieuwWachtwoord} className="veld" autoComplete="off" />
          </div>
          <div>
            <label className="label" htmlFor="marge">Inleveren na einde (min)</label>
            <input id="marge" name="marge" type="number" min={0} max={240} defaultValue={regels.marge_minuten} className="veld" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="kanaal">Inleverkanaal (kanaal-ID)</label>
          <input id="kanaal" name="kanaal" required readOnly={bewerk?.actief} inputMode="numeric" pattern="\d{15,22}" defaultValue={t?.inlever_kanaal_id ?? standaardKanaal} className="veld" />
          <p className="mt-1 text-hulp text-tekst-3">Hier plaatsen spelers hun screenshots en staat de live stand. Het startbericht gaat naar het eventkanaal.</p>
        </div>
        <div>
          <label className="label" htmlFor="tekst_eisen">Eisenbericht (met de live stand eronder)</label>
          <EmojiTekstveld serverEmojis={serverEmojis} id="tekst_eisen" name="tekst_eisen" rows={6} maxLength={1500} defaultValue={t?.teksten?.eisen ?? ""} className="veld text-sm" />
          <p className="mt-1 text-hulp text-tekst-3">
            Placeholders: {PLACEHOLDERS.map((p) => `{${p}}`).join(" ")}. Tijden in Nederlandse tijd.
          </p>
        </div>
        <div className="divide-y divide-paneel-rand rounded-lg border border-paneel-rand px-3">
          <Schakelaar naam="automatisch" label="Automatisch goedkeuren" aan={regels.automatisch}
            uitleg="Klopt alles op de screenshot, dan telt hij meteen. Uit = staff keurt alles zelf goed." />
          <Schakelaar naam="tijd_controleren" label="Datum en tijd controleren" aan={regels.tijd_controleren}
            uitleg="Alleen uitzetten voor een test met oude screenshots." />
          {!bewerk && (
            <Schakelaar naam="als_template" label="Ook opslaan als template" aan={false}
              uitleg="Bewaart deze instellingen onder de naam hieronder (bestaande naam = bijwerken)." />
          )}
        </div>
        {!bewerk && <div>
          <label className="label" htmlFor="template_naam">Naam van de template</label>
          <input id="template_naam" name="template_naam" maxLength={60} defaultValue={t?.naam ?? ""} className="veld" />
        </div>}
          </div>
        </details>
        {bewerk ? <Knop>Opslaan</Knop> : (
          <Knop bevestig={{
            vraag: "Drop-event plannen?",
            uitleg: "Op de starttijd plaatst de bot jouw startbericht en het eisenbericht.",
            ja: "Plannen", nee: "Nog niet",
          }}>Drop-event plannen</Knop>
        )}
      </ActieFormulier>
    </div>
  );
}
