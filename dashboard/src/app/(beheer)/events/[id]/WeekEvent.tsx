import { DatumTijdVeld } from "@/components/DatumTijdVeld";
import { EventTekstVelden } from "@/components/EventTekstVelden";
import { Schrijfveld } from "@/components/Schrijfveld";
import { CalendarPlus } from "lucide-react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BerichtOpsteller } from "@/components/BerichtOpsteller";
import { BotTijdlijn } from "@/components/BotTijdlijn";
import { LiveTop } from "@/components/LiveTop";
import { DUUR_ACTIVITEIT, PeriodeVelden } from "@/components/PeriodeVelden";
import { Kaart, LegeStaat, PaginaKop, Plek, Tabel, Melding } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import { annuleerEvent } from "@/lib/acties";
import { bewerkEvent, slaWinnaarsOp } from "@/lib/acties-events";
import type { WeekEventDetail } from "@/lib/data";
import { invoerVanEvent, onderwerpen } from "@/lib/domein/bericht";
import { SOORT_LABELS, STATUS_LABELS, eenheid, liveStandUit, MAX_LOCATIE, MAX_PRIJZEN, prijzenUit, staffKiestWinnaar, statusNu } from "@/lib/domein/events";
import { formatteerGetal, metricLabel } from "@/lib/domein/osrs";
import { toonTijd, utcNaarLokaalVeld } from "@/lib/domein/tijd";
import { botStappen, eventMoment } from "@/lib/domein/tijdlijn";

export type EventTab = "stand" | "berichten" | "aanpassen";

/** Detail van een BOTW, SOTW of los event: stand of uitslag, wat de bot plaatst, berichten en aanpassen. */
export function WeekEvent({ net, detail, tab, standInterval, herinnering, serverEmojis, namen }: {
  /** Net aangemaakt: zeg wat er nu gebeurt. */
  net?: boolean;
  detail: WeekEventDetail; tab: EventTab; standInterval: number; herinnering: number;
  serverEmojis: string[];
  /** RSN's om uit te kiezen bij de winnaars. */
  namen: string[];
}) {
  const { event: e, winnaars, deelnemers } = detail;
  const zelfKiezen = staffKiestWinnaar(e);
  const nu = statusNu(e); // op basis van de tijden; e.status loopt achter
  const open = ["gepland", "actief", "uitslag"].includes(nu);
  const begonnen = nu === "actief" || nu === "uitslag";
  const prijzen = prijzenUit(e.prijzen);
  const opnieuw = `/events/nieuw?${new URLSearchParams({ van: e.id, soort: e.type, metric: e.metric, titel: e.title })}`;
  const actief = open ? tab : "stand";
  const basis = `/events/${e.id}`;
  const moment = eventMoment(nu, e.starts_at, e.ends_at, STATUS_LABELS[nu] ?? e.status);
  const gestopt = nu === "geannuleerd" || nu === "annuleren";
  // Gegevens, geen functie: dit is een servercomponent.
  const vraag = {
    soort_event: e.type === "BOTW" ? "Boss of the Week" : e.type === "SOTW" ? "Skill of the Week" : "Clan-event",
    titel: e.title, onderwerp: e.metric ? metricLabel(e.metric) : "", wanneer: utcNaarLokaalVeld(e.starts_at),
    einde: utcNaarLokaalVeld(e.ends_at), prijzen: prijzen.join(", "), locatie: e.locatie ?? "",
  };
  const van = invoerVanEvent(e, onderwerpen([]));
  const berichtBasis = {
    soort_event: van.soort_event, titel: van.titel, onderwerp: van.opties[0]?.naam, wanneer: van.wanneer, einde: van.einde, prijzen: van.prijzen, locatie: e.locatie ?? "",
  };
  const stappen = botStappen({
    status: nu, start: e.starts_at, eind: e.ends_at, metric: e.metric, aangekondigd: !!e.announce_message_id,
    herinnering, standInterval,
  });

  return (
    <>
      <PaginaKop titel={e.title} soort={e.type} terug={{ href: "/events", label: "Alle events" }}
        uitleg={[SOORT_LABELS[e.type] ?? e.type, e.metric && metricLabel(e.metric), e.locatie, moment].filter(Boolean).join(" · ")}
        tabs={open ? [
          { href: basis, label: "Stand", actief: actief === "stand" },
          { href: `${basis}?tab=berichten`, label: "Berichten", actief: actief === "berichten" },
          { href: `${basis}?tab=aanpassen`, label: "Aanpassen", actief: actief === "aanpassen" },
        ] : undefined}>
        <SnelLink href={opnieuw} className="knop-secundair"><CalendarPlus aria-hidden className="size-4" /> Nog eens plannen</SnelLink>
        {open && (
          <ActieFormulier actie={annuleerEvent}>
            <input type="hidden" name="id" value={e.id} />
            <Knop variant="gevaar" bevestig={{
              vraag: `${e.title} annuleren?`,
              uitleg: "De bot haalt de aankondiging en het agenda-item binnen een minuut uit Discord. Dit kun je niet terugdraaien.",
              ja: "Event annuleren", nee: "Laten staan",
            }}>Annuleren</Knop>
          </ActieFormulier>
        )}
      </PaginaKop>

      {net && (
        <Melding soort="info">Aangemaakt. De bot kondigt het binnen een minuut aan en zet het in de Discord-agenda.</Melding>
      )}

      {actief === "stand" && (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          {!e.metric ? (
            <div className="space-y-6">
              {zelfKiezen && nu === "afgelopen" && (
                <Kaart titel="Wie heeft er gewonnen?">
                  <ActieFormulier actie={slaWinnaarsOp} className="space-y-3" bewaak>
                    <input type="hidden" name="id" value={e.id} />
                    <datalist id="winnaar-namen">{namen.map((n) => <option key={n} value={n} />)}</datalist>
                    {prijzen.map((p, i) => (
                      <div key={i}>
                        <label className="label" htmlFor={`winnaar-${i}`}>{i + 1}e plek: {p}</label>
                        <input id={`winnaar-${i}`} name="winnaar" list="winnaar-namen" maxLength={12} autoComplete="off" placeholder="RSN"
                          defaultValue={winnaars.find((w) => w.positie === i + 1)?.rsn ?? ""} className="veld max-w-sm" />
                      </div>
                    ))}
                    <Knop>Winnaars opslaan</Knop>
                  </ActieFormulier>
                </Kaart>
              )}
              {zelfKiezen && nu === "afgelopen" && winnaars.length > 0 && (
                <Kaart titel="Uitslag in Discord zetten" uitleg="Gemini kent de winnaars en de prijzen. Er gaat niets vanzelf naar Discord.">
                  <BerichtOpsteller serverEmojis={serverEmojis} basis={{
                    ...berichtBasis, feiten: [`Het event is afgelopen, dit is de uitslag. Winnaars: ${winnaars.map((w) => `${w.positie}. ${w.rsn}${w.prijs ? ` (${w.prijs})` : ""}`).join(", ")}`],
                  }} />
                </Kaart>
              )}
              {e.meedoen ? (
                <Kaart titel={`Doen mee (${deelnemers.length})`}>
                  {deelnemers.length ? (
                    <ul className="flex flex-wrap gap-2 text-sm">
                      {deelnemers.map((n, i) => <li key={i} className="rounded-full border border-paneel-rand px-3 py-1">{n}</li>)}
                    </ul>
                  ) : <LegeStaat>Nog niemand klikte op &quot;Ik doe mee&quot;.</LegeStaat>}
                </Kaart>
              ) : !(zelfKiezen && nu === "afgelopen") && (
                <Kaart titel="Over dit event">
                  <p className="text-sm text-tekst-2">Van {toonTijd(e.starts_at, "kort")} tot {toonTijd(e.ends_at, "kort")}.</p>
                  {zelfKiezen && <p className="mt-2 text-sm text-tekst-2">Na afloop vul je hier de winnaars in.</p>}
                </Kaart>
              )}
            </div>
          ) : e.status === "afgelopen" ? (
            <Kaart titel="Uitslag">
              <Tabel koppen={["Plek", "RSN", "Score", "Prijs"]} leeg={!winnaars.length} leegTekst="De bot heeft (nog) geen uitslag opgeslagen.">
                {winnaars.map((w) => (
                  <tr key={w.rsn}>
                    <td><Plek positie={w.positie} /></td>
                    <td className="font-medium"><SnelLink href={`/leden?q=${encodeURIComponent(w.rsn)}`} className="hover:text-merk hover:underline">{w.rsn}</SnelLink></td>
                    <td>{formatteerGetal(w.gained)} {eenheid(e.type, e.metric)}</td>
                    <td>{w.prijs ? <>{w.prijs}{!w.prijs_uitgekeerd && <span className="ml-2 text-hulp text-let-op">nog uitkeren</span>}</> : "—"}</td>
                  </tr>
                ))}
              </Tabel>
              {winnaars.some((w) => w.prijs && !w.prijs_uitgekeerd) && (
                <div className="mt-4"><SnelLink href="/winnaars?tab=prijzen" className="knop-secundair">Prijzen uitkeren</SnelLink></div>
              )}
            </Kaart>
          ) : (
            <Kaart titel="Stand" uitleg={nu === "uitslag" ? "Voorbij; de bot plaatst zo de uitslag." : `Van ${toonTijd(e.starts_at, "kort")} tot ${toonTijd(e.ends_at, "kort")}.`}>
              {begonnen ? <LiveTop type={e.type} metric={e.metric} stand={liveStandUit(e.live_stand)} bijgewerkt={e.stand_bijgewerkt_op} />
                : <LegeStaat>{nu === "gepland" ? `Begint ${toonTijd(e.starts_at, "kort")}.` : "Dit event loopt niet meer."}</LegeStaat>}
            </Kaart>
          )}
          <div className="space-y-6">
            {!gestopt && (
              <Kaart titel="Wat de bot plaatst">
                <BotTijdlijn stappen={stappen} />
                {e.discord_event_id && <p className="mt-4 text-hulp text-tekst-3">Staat ook in de Discord-agenda.</p>}
              </Kaart>
            )}
            {!!e.doel && (
              <Kaart titel="Doel">
                <p className="text-sm font-semibold">{formatteerGetal(e.doel)} {eenheid(e.type, e.metric)}</p>
                <p className="text-hulp text-tekst-3">{e.doel_winnaars ? `Winnaars: de ${e.doel_winnaars} hoogste boven het doel` : "Iedereen die het haalt, wint"}</p>
              </Kaart>
            )}
            {prijzen.length > 0 && (
              <Kaart titel="Prijzen" lijst>
                <ul className="divide-y divide-paneel-rand text-sm">
                  {prijzen.map((p, i) => (
                    <li key={i} className="flex justify-between gap-4 px-5 py-3"><span className="text-tekst-3">{i + 1}e</span><span className="font-semibold">{p}</span></li>
                  ))}
                </ul>
              </Kaart>
            )}
          </div>
        </div>
      )}

      {actief === "berichten" && (
        <Kaart titel="Extra bericht" uitleg="De bot kondigt het event zelf al aan. Gemini kent de datum en prijzen." className="max-w-3xl">
          <BerichtOpsteller basis={berichtBasis} serverEmojis={serverEmojis} />
        </Kaart>
      )}

      {actief === "aanpassen" && (
        <div className="max-w-2xl">
          <Kaart titel="Aanpassen"
            uitleg={e.status === "actief"
              ? "Het event loopt: de start staat vast, het einde, de titel en de prijzen kun je nog aanpassen."
              : "Is het al aangekondigd, dan werkt de bot de aankondiging en de Discord-agenda bij. Er komt geen nieuw bericht."}>
            <ActieFormulier actie={bewerkEvent} className="space-y-4" bewaak>
              <input type="hidden" name="id" value={e.id} />
              <div>
                <label className="label" htmlFor="bewerk-titel">Titel</label>
                <input id="bewerk-titel" name="titel" required maxLength={90} defaultValue={e.title} className="veld" />
              </div>
              {e.status === "gepland" ? (
                <PeriodeVelden duren={e.type === "LOS" ? DUUR_ACTIVITEIT : undefined} start={utcNaarLokaalVeld(e.starts_at)} eind={utcNaarLokaalVeld(e.ends_at)} idVoorvoegsel="bewerk-" />
              ) : (
                <div>
                  <DatumTijdVeld id="bewerk-eind" name="eind" label="Einde (NL-tijd)" required defaultValue={utcNaarLokaalVeld(e.ends_at)} />
                </div>
              )}
              {e.type === "LOS" && (
                <>
                  <div>
                    <label className="label" htmlFor="bewerk-locatie">Waar? (optioneel)</label>
                    <input id="bewerk-locatie" name="locatie" maxLength={MAX_LOCATIE} defaultValue={e.locatie ?? ""} className="veld" />
                  </div>
                  <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
                    <input type="checkbox" name="meedoen" value="ja" defaultChecked={!!e.meedoen} className="size-5 accent-schild" />
                    Knop &quot;Ik doe mee&quot; onder het bericht
                  </label>
                </>
              )}
              <fieldset>
                <legend className="label">Prijzen (optioneel)</legend>
                <div className="grid gap-3 sm:grid-cols-3">
                  {/* Met een doel krijgt elke winnaar dezelfde prijs; anders altijd een vak over, tot de grens van 10. */}
                  {Array.from({ length: e.doel ? 1 : Math.min(MAX_PRIJZEN, Math.max(3, prijzen.length + 1)) }, (_, i) => (
                    <div key={i}>
                      <label className="text-hulp text-tekst-3" htmlFor={`bewerk-prijs-${i}`}>{e.doel ? "Prijs per winnaar" : `${i + 1}e plek`}</label>
                      <input id={`bewerk-prijs-${i}`} name="prijs" maxLength={60} defaultValue={prijzen[i] ?? ""}
                        placeholder={i === 0 ? "bv. 10M gp" : "optioneel"} className="veld" />
                    </div>
                  ))}
                </div>
              </fieldset>
              <Schrijfveld id="bewerk-aankondiging" name="aankondiging" label="Aankondiging" serverEmojis={serverEmojis}
                begin={e.aankondiging ?? ""} rows={8}
                hulp={e.aankondiging ? "Precies deze tekst staat in Discord." : "Leeg laten houdt de tekst die de bot plaatste."}
                vraag={vraag} />
              <EventTekstVelden metric={e.metric} serverEmojis={serverEmojis} vraag={vraag}
                begin={(e.teksten as Record<string, unknown> | null) ?? {}} />
              <Knop>Opslaan</Knop>
            </ActieFormulier>
          </Kaart>
        </div>
      )}
    </>
  );
}
