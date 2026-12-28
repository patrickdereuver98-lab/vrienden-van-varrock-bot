"use client";

import { useRef, useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { GrootteKiezer } from "@/components/Bingo";
import { BingoPlanning } from "@/components/BingoPlanning";
import { DropEventFormulier } from "@/components/DropEventFormulier";
import { EventFormulier, plusZevenDagen, standaardTijd, type AnderEvent, type EventVoorstel, type Periode } from "@/components/EventFormulier";
import { Keuzelijst } from "@/components/Keuzelijst";
import { beginPrijzen } from "@/components/PrijsVelden";
import { SoortIcoon } from "@/components/SoortIcoon";
import { Stap } from "@/components/Stap";
import { StemEventOpsteller } from "@/components/StemEventOpsteller";
import { Kaart, Melding } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import { maakBingo } from "@/lib/acties-bingo";
import type { EventTemplate } from "@/lib/data";
import { EVENT_KEUZES, type EventKeuze } from "@/lib/domein/eventkeuzes";
import { BOSSES, SKILLS, metricLabel } from "@/lib/domein/osrs";
import type { StemOptie } from "@/lib/domein/stemevent";
import { datumTekst, lokaalNaarUtc, veldPlusMinuten } from "@/lib/domein/tijd";

/** "Nieuw event": kies de soort, en bij een boss- of skillweek welke. Titel, tijd, prijzen en tekst blijven staan als je wisselt. */
export function NieuwEvent({ voorstel, anderen, templates, template, stemOpties, serverEmojis, bingoKanaal, dropKanaal, rollen }: {
  voorstel: EventVoorstel; anderen: AnderEvent[];
  templates: EventTemplate[]; template: EventTemplate | null;
  stemOpties: StemOptie[]; serverEmojis: string[]; bingoKanaal: boolean; dropKanaal: string;
  rollen: { id: string; naam: string }[];
}) {
  const uitLink = keuzeUitLink(voorstel);
  const [keuze, setKeuze] = useState<Keuze | null>(uitLink);
  // Het menu "Nieuw" kan de soort in de link veranderen terwijl deze pagina al openstaat.
  const [vorigeLink, setVorigeLink] = useState(voorstel.type);
  if (vorigeLink !== voorstel.type) {
    setVorigeLink(voorstel.type);
    setKeuze(uitLink);
  }
  const soort = keuze?.soort;

  const [titel, setTitel] = useState<string | null>(voorstel.titel ?? (voorstel.item ? `Haal de ${voorstel.item}` : null));
  // Een onleesbare ?start= uit een link telt niet.
  const uitStart = (type?: string): Periode | null => (voorstel.start && datumTekst(voorstel.start)
    ? { start: voorstel.start, eind: type === "LOS" ? veldPlusMinuten(voorstel.start, 120)! : plusZevenDagen(voorstel.start) } : null);
  const [periode, setPeriode] = useState<Periode | null>(() => uitStart(voorstel.type));
  // Een aangeklikte drop-template wint van wat er al stond. Leeg (null) = DropEventFormulier toont de naam en
  // tijden van de template zelf, zodat ze niet meeverhuizen naar een bingo of een ander soort event.
  const [vorigeTemplate, setVorigeTemplate] = useState(template?.id);
  if (vorigeTemplate !== template?.id) {
    setVorigeTemplate(template?.id);
    if (template) {
      if (template.titel) setTitel(null);
      setPeriode(null);
    }
  }
  const [prijzen, setPrijzen] = useState(() => beginPrijzen(voorstel.prijzen));
  const [aankondiging, setAankondiging] = useState("");
  const [standaard] = useState<Periode>(() => ({ start: standaardTijd(1), eind: standaardTijd(8) }));
  // Een half leeggemaakt datumveld telt niet.
  const later = periode && datumTekst(periode.start) && datumTekst(periode.eind) && lokaalNaarUtc(periode.start) > new Date() ? periode : null;

  // Van soort wisselen: de gekozen boss of skill blijft alleen staan als hij er ook bij hoort.
  // Een drop-event, bingo of stemming heeft eigen velden die niet meeverhuizen: dan eerst vragen.
  const stap2 = useRef<HTMLDivElement>(null);
  const kiesSoort = (nieuw: EventKeuze) => {
    if (nieuw === soort) return;
    if (soort && EIGEN_VELDEN.includes(soort) && stap2.current?.querySelector("[data-gewijzigd]")
      && !window.confirm("Wat je hieronder hebt ingevuld, gaat dan weg. Toch wisselen?")) return;
    // Tijden uit de link (agenda) die nog niet zijn aangepast: een eigen event duurt twee uur, de rest een week.
    const oudeTijd = uitStart(soort);
    if (oudeTijd && periode?.start === oudeTijd.start && periode.eind === oudeTijd.eind) setPeriode(uitStart(nieuw));
    setKeuze((oud) => ({
      soort: nieuw, metric: oud && nieuw !== "LOS" && metricsVoor(nieuw).includes(oud.metric) ? oud.metric : "",
    }));
  };
  const metrics = soort ? metricsVoor(soort) : [];
  const klaarVoorStap2 = !!keuze && (keuze.metric !== "" || (soort !== "BOTW" && soort !== "SOTW"));

  return (
    <>
      <Stap nummer={1} titel="Wat gaan we doen?">
        <Kaart className="max-w-3xl">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {EVENT_KEUZES.map((k) => (
              <button key={k.soort} type="button" aria-pressed={soort === k.soort} onClick={() => kiesSoort(k.soort)}
                className={`knop-secundair !justify-start !py-3 text-left max-sm:!gap-2 max-sm:!px-2.5 ${soort === k.soort ? "!border-merk !bg-goud-zacht" : ""}`}>
                <SoortIcoon soort={k.soort} />{k.naam}
              </button>
            ))}
          </div>
          {keuze && <p className="mt-3 text-hulp text-tekst-3">{EVENT_KEUZES.find((k) => k.soort === soort)?.uitleg}</p>}
          {keuze && soort !== "LOS" && metrics.length > 0 && (
            <div className="mt-4 max-w-sm">
              <label className="label" htmlFor="kies-metric">
                {soort === "BOTW" ? "Welke boss?" : "Welke skill?"}
              </label>
              <Keuzelijst id="kies-metric" className="veld" value={keuze.metric} onChange={(e) => setKeuze({ ...keuze, metric: e.target.value })}>
                <option value="">Kies…</option>
                {metrics.map(metricOptie)}
              </Keuzelijst>
            </div>
          )}
        </Kaart>
      </Stap>
      {keuze && klaarVoorStap2 && (
        <div className="mt-7" ref={stap2}>
          {(soort === "LOS" || soort === "BOTW" || soort === "SOTW") && (
            <EventFormulier rollen={rollen} key={soort} begin={voorstel.type !== soort ? undefined : (voorstel.metric ?? "") === keuze.metric ? voorstel : { prijzen: voorstel.prijzen, locatie: voorstel.locatie, meedoen: voorstel.meedoen }} type={soort} metric={keuze.metric} titel={titel ?? ""} onTitel={setTitel}
              periode={periode ?? (soort === "LOS" ? { start: standaard.start, eind: veldPlusMinuten(standaard.start, 120) ?? standaard.eind } : standaard)} onPeriode={setPeriode}
              prijzen={prijzen} onPrijzen={setPrijzen} aankondiging={aankondiging} onAankondiging={setAankondiging} anderen={anderen} serverEmojis={serverEmojis} />
          )}
          {soort === "DROP" && (
              <Kaart>
                <DropEventFormulier rollen={rollen} key={keuze.item ?? ""} serverEmojis={serverEmojis} templates={keuze.item ? [] : templates}
                  gekozen={keuze.item ? null : template} basisHref="/events/nieuw?soort=DROP" items={keuze.item ? [keuze.item] : undefined}
                  standaardKanaal={dropKanaal} titel={titel} onTitel={setTitel} periode={periode} onPeriode={setPeriode} />
              </Kaart>
          )}
          {soort === "BINGO" && (
            <Stap nummer={2} titel="Bingo instellen">
              {!bingoKanaal && (
                <Melding soort="waarschuwing">
                  Er is nog geen #bingo-kanaal ingesteld. Doe dat bij <SnelLink href="/instellingen?tab=kanalen" className="underline">Instellingen</SnelLink> of
                  in Discord met <code>/config kanaal bingo</code>.
                </Melding>
              )}
              <Kaart className="max-w-3xl" uitleg="Na het aanmaken zet je de items erop en verdeel je de teams. Er gaat nog niets naar Discord.">
                <ActieFormulier actie={maakBingo} bewaak className="space-y-4">
                  <div>
                    <label className="label" htmlFor="bingo-titel">Titel</label>
                    <input id="bingo-titel" name="titel" required maxLength={80} placeholder="bv. Winterbingo" className="veld"
                      value={titel ?? ""} onChange={(e) => setTitel(e.target.value)} />
                  </div>
                  <GrootteKiezer waarde={5} />
                  <BingoPlanning start={later && lokaalNaarUtc(later.start).toISOString()} eind={later && lokaalNaarUtc(later.eind).toISOString()} />
                  <Knop>Aanmaken en items kiezen</Knop>
                </ActieFormulier>
              </Kaart>
            </Stap>
          )}
          {soort === "STEM" && (
            <Stap nummer={2} titel="Waar mogen de leden op stemmen?">
              <Kaart className="max-w-3xl">
                <StemEventOpsteller catalogus={stemOpties} serverEmojis={serverEmojis} />
              </Kaart>
            </Stap>
          )}
        </div>
      )}
    </>
  );
}

const EIGEN_VELDEN: EventKeuze[] = ["DROP", "BINGO", "STEM"];

type Keuze = { soort: EventKeuze; metric: string; item?: string };

const metricOptie = (m: string) => <option key={m} value={m}>{metricLabel(m)}</option>;

/** Welke bosses of skills je bij deze soort kunt kiezen. */
function metricsVoor(soort: EventKeuze): readonly string[] {
  return soort === "BOTW" ? BOSSES : soort === "SOTW" ? SKILLS : soort === "LOS" ? [...BOSSES, ...SKILLS] : [];
}

/** ?soort= en ?metric= uit een link (Events, menu "Nieuw", winnaar van een stemming). */
function keuzeUitLink(v: EventVoorstel): Keuze | null {
  const soort = EVENT_KEUZES.find((k) => k.soort === v.type)?.soort;
  if (!soort) return null;
  if (soort === "DROP") return { soort, metric: "", item: v.item };
  return { soort, metric: v.metric && metricsVoor(soort).includes(v.metric) ? v.metric : "" };
}
