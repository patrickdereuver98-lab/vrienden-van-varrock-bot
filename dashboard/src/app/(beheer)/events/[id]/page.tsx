import { ExternalLink, ImageOff } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AiTeller } from "@/components/AiTeller";
import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DropEventFormulier } from "@/components/DropEventFormulier";
import { DropVelden } from "@/components/nakijken/DropVelden";
import { Badge, Kaart, LegeStaat, Melding, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { Zoekbalk } from "@/components/Zoekbalk";
import { ZijPaneel } from "@/components/ZijPaneel";
import { SnelLink } from "@/components/SnelLink";
import { beoordeelDrop } from "@/lib/acties-drop";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { annuleerEvent } from "@/lib/acties";
import {
  dropStandUit, dropUitslagUit, gpTekst, itemsTekst, regelsUit, type DropInzending,
} from "@/lib/domein/drop";
import { STATUS_LABELS } from "@/lib/domein/events";
import { toonTijd, utcNaarLokaalVeld } from "@/lib/domein/tijd";
import { bevatAlles, eenVan, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

import { WeekEvent } from "./WeekEvent";

export const metadata: Metadata = { title: "Event" };

const STATUS: Record<string, { soort: BadgeSoort; label: string }> = {
  nieuw: { soort: "neutraal", label: "wordt gelezen" },
  goedgekeurd: { soort: "goed", label: "telt" },
  twijfel: { soort: "waarschuwing", label: "nakijken" },
  afgekeurd: { soort: "fout", label: "telt niet" },
};

function Screenshot({ url }: { url?: string }) {
  if (!url) {
    return (
      <div className="flex h-40 w-full items-center justify-center rounded-lg border border-dashed border-paneel-rand text-tekst-3">
        <ImageOff aria-hidden className="size-4" /><span className="sr-only">geen screenshot</span>
      </div>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="group block overflow-hidden rounded-lg border border-paneel-rand">
      {/* eslint-disable-next-line @next/next/no-img-element -- tijdelijke Supabase-link, geen optimalisatie nodig */}
      <img src={url} alt="Screenshot van de inzending" className="max-h-96 w-full bg-black/40 object-contain transition group-hover:opacity-90" />
    </a>
  );
}

/** Een eerder besluit herzien; nieuwe twijfelgevallen kijk je na op /nakijken. */
function Herzien({ inz, url }: { inz: DropInzending; url?: string }) {
  return (
    <div className="space-y-4">
      <Screenshot url={url} />
      <ActieFormulier actie={beoordeelDrop} className="space-y-3">
        <DropVelden inz={inz} />
        <div className="flex flex-wrap gap-2">
          <Knop naam="besluit" waarde="goed">Goedkeuren</Knop>
          <Knop naam="besluit" waarde="fout" variant="secundair">Afkeuren</Knop>
        </div>
      </ActieFormulier>
    </div>
  );
}

type Params = { q?: string; status?: string; herzie?: string; tab?: string; nieuw?: string };

export default async function EventDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Params>;
}) {
  await vereisBeheerder();
  const [{ id }, p] = await Promise.all([params, searchParams]);
  // Meestal is het geen drop-event; dan is alles in één ronde binnen.
  const [type, week, inst, serverEmojis, leden] = await Promise.all([
    data.eventType(id), data.weekEventDetail(id), data.instellingen(), data.serverEmojis(), data.leden().catch(() => []),
  ]);
  if (!type) notFound();
  if (type !== "DROP") {
    if (!week) notFound();
    return <WeekEvent net={p.nieuw === "1"} detail={week} standInterval={Number(inst.stand_interval_minuten ?? 60)}
      tab={p.tab === "berichten" || p.tab === "aanpassen" ? p.tab : "stand"} herinnering={Number(inst.reminder_minutes ?? 60)}
      serverEmojis={serverEmojis} namen={leden.flatMap((l) => (l.rsn && l.status !== "verlaten" ? [l.rsn] : [])).sort((a, b) => a.localeCompare(b, "nl"))} />;
  }
  const detail = await data.dropEventDetail(id);
  if (!detail) notFound();
  const { event, inzendingen, screenshots } = detail;
  const regels = regelsUit(event.regels);
  const stand = dropStandUit(event.live_stand);
  const uitslag = dropUitslagUit(event.uitslag);
  const nakijken = inzendingen.filter((i) => i.status === "twijfel").reverse();
  const inleverenTot = new Date(Date.parse(event.ends_at) + regels.marge_minuten * 60_000);
  const z = parseZoek(zoekUitParams({ q: p.q, status: p.status }, ["status"]), ["status"]);
  const gefilterd = inzendingen.filter((i) => bevatAlles(z.tekst, [i.rsn, i.naam, itemsTekst(i.items), i.reden])
    && eenVan(z.filters.status, i.status));
  const waarden = Object.fromEntries(Object.entries({ q: p.q, status: p.status }).filter(([, v]) => v)) as Record<string, string>;
  const hier = `/events/${event.id}${Object.keys(waarden).length ? `?${new URLSearchParams(waarden)}` : ""}`;
  const open = event.status === "gepland" || event.status === "actief";
  const herzien = open ? inzendingen.find((i) => i.id === p.herzie && i.status !== "nieuw") : undefined;
  const aanpassen = open && p.tab === "aanpassen";
  const teksten = (event.teksten ?? {}) as { start?: string; eisen?: string };
  const herzieHref = (inzId: string) => `/events/${event.id}?${new URLSearchParams({ ...waarden, herzie: inzId })}`;

  return (
    <>
      <PaginaKop titel={event.title} soort="DROP" terug={{ href: "/events", label: "Alle events" }}
        uitleg={`Drop-event · ${toonTijd(event.starts_at, "kort")} t/m ${toonTijd(event.ends_at, "kort")} · inleveren tot ${toonTijd(inleverenTot, "kort")} · wachtwoord ${event.wachtwoord ?? "?"}`}
        tabs={open ? [
          { href: `/events/${event.id}`, label: "Stand", actief: !aanpassen },
          { href: `/events/${event.id}?tab=aanpassen`, label: "Aanpassen", actief: aanpassen },
        ] : undefined}>
        {open && (
          <ActieFormulier actie={annuleerEvent}>
            <input type="hidden" name="id" value={event.id} />
            <Knop variant="gevaar" bevestig={{
              vraag: `${event.title} annuleren?`,
              uitleg: "De bot haalt de aankondiging en het agenda-item binnen een minuut uit Discord. Dit kun je niet terugdraaien.",
              ja: "Event annuleren", nee: "Laten staan",
            }}>Annuleren</Knop>
          </ActieFormulier>
        )}
      </PaginaKop>
      {p.nieuw === "1" && (
        <Melding soort="info">Gepland. Op de starttijd plaatst de bot het startbericht en het eisenbericht.</Melding>
      )}
      <div className="mb-6 flex flex-wrap gap-2">
        <Badge>{STATUS_LABELS[event.status] ?? event.status}</Badge>
        <Badge soort="goud">pot {gpTekst(regels.pot_gp)}</Badge>
        {regels.hoofdprijs_gp > 0 && <Badge soort="goud">hoofdprijs {gpTekst(regels.hoofdprijs_gp)}</Badge>}
        <Badge>{regels.items.length === 1 ? "1 item telt mee" : `${regels.items.length} items tellen mee`}</Badge>
        {!regels.automatisch && <Badge soort="waarschuwing">staff keurt alles goed</Badge>}
        {open && <AiTeller inst={inst} />}
        {!regels.tijd_controleren && <Badge soort="waarschuwing">tijd wordt niet gecontroleerd (test)</Badge>}
      </div>
      {!aanpassen && open && nakijken.length > 0 && (
        <Melding soort="waarschuwing">
          {nakijken.length === 1 ? "1 screenshot wacht" : `${nakijken.length} screenshots wachten`} op nakijken
          {new Date() >= inleverenTot ? "; de uitslag wacht daarop" : ""}.{" "}
          <SnelLink href={`/nakijken?van=${event.id}`} className="font-semibold underline">Nakijken</SnelLink>
        </Melding>
      )}

      {aanpassen && (
        <div className="max-w-3xl">
          <Kaart titel="Aanpassen" uitleg={event.status === "actief"
            ? "Het event loopt: de start en het inleverkanaal staan vast. Gewijzigde items gelden voor screenshots vanaf nu."
            : "De bot neemt je wijzigingen over in de Discord-agenda en in de berichten."}>
            <DropEventFormulier key={event.id} serverEmojis={serverEmojis} templates={[]} basisHref=""
              bewerk={{ id: event.id, actief: event.status === "actief" }}
              periode={{ start: utcNaarLokaalVeld(event.starts_at), eind: utcNaarLokaalVeld(event.ends_at) }}
              gekozen={{ id: event.id, naam: "", titel: event.title, teksten: { start: teksten.start ?? "", eisen: teksten.eisen ?? "" },
                regels: event.regels, inlever_kanaal_id: event.inlever_kanaal_id ?? null, wachtwoord: event.wachtwoord ?? null,
                start_tijd: null, eind_tijd: null }} />
          </Kaart>
        </div>
      )}

      {!aanpassen && <>
      <div>
        <Kaart titel={uitslag ? "Uitslag" : "Live stand"} uitleg="Naam, aantal items en waarde (GE-prijs bij de start).">
          {uitslag ? (
            <div className="space-y-3 text-sm">
              <ol className="space-y-1">
                {uitslag.regels.map((r, i) => (
                  <li key={r.naam} className="flex justify-between gap-3">
                    <span className="text-tekst">{i + 1}. {r.naam}</span>
                    <span className="text-tekst-2">{r.items} · {gpTekst(r.waarde)} → <strong className="text-merk">{gpTekst(r.prijs)}</strong></span>
                  </li>
                ))}
              </ol>
              {uitslag.hoofdprijs_uitleg && <p className="text-hulp text-tekst-3">Hoofdprijs: {uitslag.hoofdprijs_uitleg}.</p>}
              <p className="text-hulp text-tekst-3">Over van de pot: {gpTekst(uitslag.rest_gp)}. Uitkeren afvinken bij <SnelLink href="/winnaars?tab=prijzen" className="underline">Prijzen</SnelLink>.</p>
            </div>
          ) : stand.length ? (
            <ol className="space-y-1 text-sm">
              {stand.map((s) => (
                <li key={s.positie} className="flex justify-between gap-3">
                  <span className="text-tekst">{s.positie}. {s.rsn}</span>
                  <span className="text-tekst-2">{s.items} item{s.items === 1 ? "" : "s"} · {gpTekst(s.waarde)}</span>
                </li>
              ))}
            </ol>
          ) : <LegeStaat>Nog geen goedgekeurde drops.</LegeStaat>}
        </Kaart>
      </div>

      <Kaart titel={`Alle inzendingen (${inzendingen.length})`} className="mt-6"
        uitleg={!open ? undefined : "Klopt een besluit niet? Kies Opnieuw beoordelen; de stand rekent dan mee."}>
        <Zoekbalk placeholder="Zoek op speler, item of reden" waarden={waarden} aantal={gefilterd.length} totaal={inzendingen.length}
          eenheid="screenshots" filters={[{ naam: "status", label: "Status", opties: Object.entries(STATUS).map(([k, v]) => ({ waarde: k, label: v.label })) }]} />
        <Tabel koppen={["Speler", "Items", "Tijd op screenshot", "Status", "Reden", ""]} leeg={!gefilterd.length}
          leegTekst={inzendingen.length ? "Geen screenshots gevonden. Pas je zoekopdracht aan." : "Nog geen screenshots ingeleverd."}>
          {gefilterd.map((i) => (
            <tr key={i.id}>
              <td><div className="font-medium text-tekst">{i.rsn ?? i.naam ?? "?"}</div>{i.rsn && i.naam && <div className="text-hulp text-tekst-3">{i.naam}</div>}</td>
              <td className="whitespace-pre-line text-tekst-2">{itemsTekst(i.items) || "—"}</td>
              <td className="whitespace-nowrap text-tekst-2">{toonTijd(i.screenshot_tijd, "kort")}</td>
              <td><Badge soort={STATUS[i.status]?.soort}>{STATUS[i.status]?.label ?? i.status}</Badge></td>
              <td className="max-w-md text-tekst-2">{i.reden ?? "—"}{i.beoordeeld_door && i.beoordeeld_door !== "AI" && <div className="text-hulp text-tekst-3">door {i.beoordeeld_door}</div>}</td>
              <td className="whitespace-nowrap text-right">
                <span className="inline-flex items-center gap-3">
                  {screenshots[i.id] && (
                    <a href={screenshots[i.id]} target="_blank" rel="noreferrer" className="raak inline-flex items-center gap-1 text-sm text-tekst-2 hover:text-tekst">
                      Screenshot <ExternalLink aria-hidden className="size-3.5" />
                    </a>
                  )}
                  {open && (i.status === "goedgekeurd" || i.status === "afgekeurd") && (
                    <SnelLink href={herzieHref(i.id)} scroll={false} className="raak text-sm text-merk hover:underline">Opnieuw beoordelen</SnelLink>
                  )}
                </span>
              </td>
            </tr>
          ))}
        </Tabel>
      </Kaart>
      </>}

      {herzien && (
        <ZijPaneel titel={`Opnieuw beoordelen: ${herzien.rsn ?? herzien.naam ?? "inzending"}`} sluitHref={hier}>
          <p className="mb-4 text-sm text-tekst-2">
            Nu: <Badge soort={STATUS[herzien.status]?.soort}>{STATUS[herzien.status]?.label ?? herzien.status}</Badge>
            {herzien.reden && <> · {herzien.reden}</>}
          </p>
          <Herzien key={herzien.id} inz={herzien} url={screenshots[herzien.id]} />
        </ZijPaneel>
      )}
    </>
  );
}
