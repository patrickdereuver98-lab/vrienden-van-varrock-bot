import { CalendarPlus } from "lucide-react";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { LiveTop } from "@/components/LiveTop";
import { PeriodeVelden } from "@/components/PeriodeVelden";
import { Badge, Kaart, LegeStaat, PaginaKop, Plek, Tabel, type BadgeSoort } from "@/components/ui";
import { annuleerEvent } from "@/lib/acties";
import { bewerkEvent } from "@/lib/acties-events";
import type { WeekEventDetail } from "@/lib/data";
import { SOORT_LABELS, STATUS_LABELS, eenheid, liveStandUit, prijzenUit, statusNu } from "@/lib/domein/events";
import { formatteerGetal, metricLabel } from "@/lib/domein/osrs";
import { toonTijd, utcNaarLokaalVeld } from "@/lib/domein/tijd";

const STATUS_KLEUR: Record<string, BadgeSoort> = {
  gepland: "info", actief: "goed", uitslag: "waarschuwing", afgelopen: "goud", annuleren: "waarschuwing", geannuleerd: "fout",
};

/** Detail van een BOTW, SOTW of los event: stand of uitslag, aanpassen zolang het loopt, en nog eens plannen. */
export function WeekEvent({ detail, standInterval }: { detail: WeekEventDetail; standInterval: number }) {
  const { event: e, winnaars } = detail;
  const nu = statusNu(e); // op basis van de tijden; e.status loopt achter
  const open = ["gepland", "actief", "uitslag"].includes(nu);
  const begonnen = nu === "actief" || nu === "uitslag";
  const prijzen = prijzenUit(e.prijzen);
  const opnieuw = `/events?${new URLSearchParams({ nieuw: "1", soort: e.type, metric: e.metric, titel: e.title })}`;

  return (
    <>
      <PaginaKop titel={e.title}
        uitleg={`${SOORT_LABELS[e.type] ?? e.type}${e.metric ? ` · ${metricLabel(e.metric)}` : ""} · ${toonTijd(e.starts_at, "kort")} t/m ${toonTijd(e.ends_at, "kort")}`}>
        <div className="flex flex-wrap gap-2">
          <Link href="/events?tab=planning" className="knop-secundair">Alle events</Link>
          <Link href={opnieuw} className="knop-primair"><CalendarPlus aria-hidden className="size-4" /> Nog eens plannen</Link>
        </div>
      </PaginaKop>
      <div className="mb-6 flex flex-wrap gap-2">
        <Badge soort={STATUS_KLEUR[nu]}>{STATUS_LABELS[nu] ?? e.status}</Badge>
        {e.announce_message_id ? <Badge soort="goed">aangekondigd</Badge> : open && <Badge>nog niet aangekondigd</Badge>}
        {e.discord_event_id && <Badge>in de Discord-agenda</Badge>}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {!e.metric ? (
          <Kaart titel="Over dit event">
            <p className="text-sm text-tekst-2">Er hoort geen boss of skill bij, dus er is geen stand en geen uitslag.</p>
            {prijzen.length > 0 && <p className="mt-3 text-hulp text-tekst-3">Prijzen: {prijzen.map((p, i) => `${i + 1}. ${p}`).join(" · ")}</p>}
          </Kaart>
        ) : e.status === "afgelopen" ? (
          <Kaart titel="Uitslag">
            <Tabel koppen={["Plek", "RSN", "Score", "Prijs"]} leeg={!winnaars.length} leegTekst="De bot heeft (nog) geen uitslag opgeslagen.">
              {winnaars.map((w) => (
                <tr key={w.rsn}>
                  <td><Plek positie={w.positie} /></td>
                  <td className="font-medium"><Link href={`/leden?q=${encodeURIComponent(w.rsn)}`} className="hover:text-goud-licht hover:underline">{w.rsn}</Link></td>
                  <td>{formatteerGetal(w.gained)} {eenheid(e.type, e.metric)}</td>
                  <td>{w.prijs ? <>{w.prijs}{!w.prijs_uitgekeerd && <span className="ml-2 text-hulp text-let-op">nog uitkeren</span>}</> : "—"}</td>
                </tr>
              ))}
            </Tabel>
            {winnaars.some((w) => w.prijs && !w.prijs_uitgekeerd) && (
              <div className="mt-4"><Link href="/winnaars?tab=prijzen" className="knop-secundair">Prijzen uitkeren</Link></div>
            )}
          </Kaart>
        ) : (
          <Kaart titel="Stand" uitleg={nu === "uitslag" ? "Voorbij; de bot plaatst zo de uitslag." : nu === "actief" ? `In Discord elk ${standInterval} min bijgewerkt.` : "De stand begint bij de start."}>
            {begonnen ? <LiveTop type={e.type} metric={e.metric} stand={liveStandUit(e.live_stand)} bijgewerkt={e.stand_bijgewerkt_op} />
              : <LegeStaat>{nu === "gepland" ? `Begint ${toonTijd(e.starts_at, "kort")}.` : "Dit event loopt niet meer."}</LegeStaat>}
            {prijzen.length > 0 && <p className="mt-3 text-hulp text-tekst-3">Prijzen: {prijzen.map((p, i) => `${i + 1}. ${p}`).join(" · ")}</p>}
          </Kaart>
        )}

        {open ? (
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
                <PeriodeVelden start={utcNaarLokaalVeld(e.starts_at)} eind={utcNaarLokaalVeld(e.ends_at)} idVoorvoegsel="bewerk-" />
              ) : (
                <div>
                  <label className="label" htmlFor="bewerk-eind">Einde (NL-tijd)</label>
                  <input id="bewerk-eind" name="eind" type="datetime-local" required defaultValue={utcNaarLokaalVeld(e.ends_at)} className="veld" />
                </div>
              )}
              <div>
                <label className="label" htmlFor="bewerk-prijzen">Prijzen per plek</label>
                <input id="bewerk-prijzen" name="prijzen" maxLength={600} defaultValue={prijzen.join(", ")}
                  placeholder="bv. 10M gp, 5M gp, 2M gp" className="veld" />
              </div>
              <Knop>Opslaan</Knop>
            </ActieFormulier>
            <p className="mt-5 text-sm text-tekst-2">
              <Link href={`/berichten?event=${e.id}`} className="text-goud-licht underline">Extra bericht of poll over dit event schrijven</Link>
            </p>
            <div className="mt-5 border-t border-paneel-rand pt-4">
              <ActieFormulier actie={annuleerEvent}>
                <input type="hidden" name="id" value={e.id} />
                <Knop variant="gevaar" klein bevestig={{
                  vraag: `${e.title} annuleren?`,
                  uitleg: "De bot haalt de aankondiging en het agenda-item binnen een minuut uit Discord. Dit kun je niet terugdraaien.",
                  ja: "Event annuleren", nee: "Laten staan",
                }}>Event annuleren</Knop>
              </ActieFormulier>
            </div>
          </Kaart>
        ) : (
          <Kaart titel="Nog eens?">
            <p className="text-sm text-tekst-2">Plan hetzelfde event opnieuw; de titel, de soort en de boss of skill staan dan al ingevuld.</p>
            <div className="mt-4"><Link href={opnieuw} className="knop-secundair"><CalendarPlus aria-hidden className="size-4" /> Nog eens plannen</Link></div>
          </Kaart>
        )}
      </div>
    </>
  );
}
