import { CircleAlert, CircleCheck, CircleX, ExternalLink, ImageOff, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, LegeStaat, Melding, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { Zoekbalk } from "@/components/Zoekbalk";
import { ZijPaneel } from "@/components/ZijPaneel";
import { beoordeelDrop } from "@/lib/acties-drop";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { annuleerEvent } from "@/lib/acties";
import { openConcept } from "@/lib/domein/ai";
import {
  dropStandUit, dropUitslagUit, gpTekst, itemsTekst, regelsUit, type Controle, type DropInzending,
} from "@/lib/domein/drop";
import { STATUS_LABELS } from "@/lib/domein/events";
import { toonTijd } from "@/lib/domein/tijd";
import { bevatAlles, eenVan, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

import { WeekEvent } from "./WeekEvent";

export const metadata: Metadata = { title: "Event" };

const STATUS: Record<string, { soort: BadgeSoort; label: string }> = {
  nieuw: { soort: "neutraal", label: "wordt gelezen" },
  goedgekeurd: { soort: "goed", label: "telt" },
  twijfel: { soort: "waarschuwing", label: "nakijken" },
  afgekeurd: { soort: "fout", label: "telt niet" },
};

const CONTROLE_ICOON = {
  goed: <CircleCheck aria-label="klopt" className="size-4 shrink-0 text-goed" />,
  twijfel: <CircleAlert aria-label="twijfel" className="size-4 shrink-0 text-let-op" />,
  fout: <CircleX aria-label="klopt niet" className="size-4 shrink-0 text-fout" />,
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

function Controles({ controles }: { controles: Controle[] | null }) {
  if (!controles?.length) return null;
  return (
    <ul className="space-y-1 text-sm">
      {controles.map((c, i) => (
        <li key={i} className="flex gap-2 text-tekst-2">{CONTROLE_ICOON[c.uitkomst] ?? null}<span>{c.tekst}</span></li>
      ))}
    </ul>
  );
}

function Nakijken({ inz, eventId, url }: { inz: DropInzending; eventId: string; url?: string }) {
  const ai = inz.ai;
  const items = inz.items?.length ? inz.items : ai?.items ?? [];
  return (
    <li className="grid gap-4 rounded-xl border border-paneel-rand bg-paneel-hoog p-4 md:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-3">
        <Screenshot url={url} />
        <Controles controles={inz.controles} />
      </div>
      <ActieFormulier actie={beoordeelDrop} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={inz.id} />
        <input type="hidden" name="event_id" value={eventId} />
        <div className="text-sm">
          <div className="font-medium text-tekst">{inz.naam ?? "Onbekend"}</div>
          <div className="text-hulp text-tekst-3">gepost {toonTijd(inz.created_at, "kort")}</div>
        </div>
        {ai && (
          <p className="flex gap-2 rounded-lg bg-paneel-hoog px-3 py-2 text-sm text-tekst-2">
            <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-goud-diep" />
            <span>
              RSN {ai.rsn || "?"} · {ai.datum || "geen datum"} {ai.tijd || ""} · wachtwoord “{ai.wachtwoord || "?"}”
              {ai.uitleg && <span className="mt-1 block text-hulp text-tekst-3">AI: “{ai.uitleg}” ({Math.round((ai.zekerheid ?? 0) * 100)}% zeker)</span>}
            </span>
          </p>
        )}
        <div>
          <label className="label" htmlFor={`rsn-${inz.id}`}>RSN</label>
          <input id={`rsn-${inz.id}`} name="rsn" maxLength={40} defaultValue={inz.rsn ?? ai?.rsn ?? ""} className="veld" />
        </div>
        <div>
          <label className="label" htmlFor={`items-${inz.id}`}>Items (één per regel, bv. 2x Dharok&apos;s helm)</label>
          <textarea id={`items-${inz.id}`} name="items" rows={3} defaultValue={itemsTekst(items)} className="veld text-sm" />
        </div>
        <input name="reden" maxLength={200} placeholder="Reden bij afkeuren (komt onder de screenshot)" aria-label="Reden bij afkeuren" className="veld" />
        <input name="les" maxLength={500} placeholder="Les voor de AI (optioneel), bv. kleine wapen-iconen in de kist tellen ook"
          aria-label="Les voor de AI (optioneel)" className="veld" />
        <div className="flex flex-wrap gap-2">
          <Knop naam="besluit" waarde="goed">Goedkeuren</Knop>
          <Knop naam="besluit" waarde="fout" variant="secundair">Afkeuren</Knop>
        </div>
      </ActieFormulier>
    </li>
  );
}

type Params = { q?: string; status?: string; herzie?: string; tab?: string };

export default async function EventDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Params>;
}) {
  await vereisBeheerder();
  const [{ id }, p] = await Promise.all([params, searchParams]);
  const type = await data.eventType(id);
  if (!type) notFound();
  if (type !== "DROP") {
    const [week, inst, concepten, serverEmojis] = await Promise.all([
      data.weekEventDetail(id), data.instellingen(), data.aiConcepten([id]), data.serverEmojis(),
    ]);
    if (!week) notFound();
    return <WeekEvent detail={week} standInterval={Number(inst.stand_interval_minuten ?? 60)}
      tab={p.tab === "berichten" || p.tab === "aanpassen" ? p.tab : "stand"} herinnering={Number(inst.reminder_minutes ?? 60)}
      concept={openConcept(concepten, id)} serverEmojis={serverEmojis} />;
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
  const herzien = event.status !== "afgelopen" ? inzendingen.find((i) => i.id === p.herzie && i.status !== "nieuw") : undefined;
  const herzieHref = (inzId: string) => `/events/${event.id}?${new URLSearchParams({ ...waarden, herzie: inzId })}`;

  return (
    <>
      <PaginaKop titel={event.title} soort="DROP" terug={{ href: "/events", label: "Alle events" }}
        uitleg={`Drop-event · ${toonTijd(event.starts_at, "kort")} t/m ${toonTijd(event.ends_at, "kort")} · inleveren tot ${toonTijd(inleverenTot, "kort")} · wachtwoord ${event.wachtwoord ?? "?"}`}>
        {(event.status === "gepland" || event.status === "actief") && (
          <ActieFormulier actie={annuleerEvent}>
            <input type="hidden" name="id" value={event.id} />
            <Knop variant="gevaar" bevestig={{
              vraag: `${event.title} annuleren?`,
              uitleg: "De bot haalt de aankondiging en het agenda-item binnen een minuut uit Discord. Dit kun je niet terugdraaien.",
              ja: "Event annuleren", nee: "Laten staan",
            }}>Event annuleren</Knop>
          </ActieFormulier>
        )}
      </PaginaKop>
      <div className="mb-6 flex flex-wrap gap-2">
        <Badge>{STATUS_LABELS[event.status] ?? event.status}</Badge>
        <Badge soort="goud">pot {gpTekst(regels.pot_gp)}</Badge>
        {regels.hoofdprijs_gp > 0 && <Badge soort="goud">hoofdprijs {gpTekst(regels.hoofdprijs_gp)}</Badge>}
        <Badge>{regels.items.length} items tellen mee</Badge>
        {!regels.automatisch && <Badge soort="waarschuwing">staff keurt alles goed</Badge>}
        {!regels.tijd_controleren && <Badge soort="waarschuwing">tijd wordt niet gecontroleerd (test)</Badge>}
      </div>
      {event.status === "afgelopen" ? null : nakijken.length > 0 && new Date() >= inleverenTot && (
        <Melding soort="waarschuwing">De uitslag wacht op het nakijken van {nakijken.length} screenshot(s).</Melding>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Kaart titel={`Nakijken (${nakijken.length})`}
          uitleg="De AI twijfelde of iets klopte niet helemaal. Pas zo nodig RSN en items aan en keur goed, of keur af met een reden.">
          {nakijken.length ? (
            <ul className="space-y-4">
              {nakijken.map((i) => <Nakijken key={i.id} inz={i} eventId={event.id} url={screenshots[i.id]} />)}
            </ul>
          ) : <LegeStaat>Niets na te kijken.</LegeStaat>}
        </Kaart>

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
              <p className="text-hulp text-tekst-3">Over van de pot: {gpTekst(uitslag.rest_gp)}. Uitkeren afvinken bij <Link href="/winnaars?tab=prijzen" className="underline">Prijzen</Link>.</p>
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
        uitleg={event.status === "afgelopen" ? undefined : "Klopt een besluit niet? Kies Opnieuw beoordelen; de stand rekent dan mee."}>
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
                    <a href={screenshots[i.id]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-tekst-2 hover:text-tekst">
                      Screenshot <ExternalLink aria-hidden className="size-3.5" />
                    </a>
                  )}
                  {event.status !== "afgelopen" && (i.status === "goedgekeurd" || i.status === "afgekeurd") && (
                    <Link href={herzieHref(i.id)} scroll={false} className="text-sm text-merk hover:underline">Opnieuw beoordelen</Link>
                  )}
                </span>
              </td>
            </tr>
          ))}
        </Tabel>
      </Kaart>

      {herzien && (
        <ZijPaneel titel={`Opnieuw beoordelen: ${herzien.rsn ?? herzien.naam ?? "inzending"}`} sluitHref={hier}>
          <p className="mb-4 text-sm text-tekst-2">
            Nu: <Badge soort={STATUS[herzien.status]?.soort}>{STATUS[herzien.status]?.label ?? herzien.status}</Badge>
            {herzien.reden && <> · {herzien.reden}</>}
          </p>
          <ul><Nakijken inz={herzien} eventId={event.id} url={screenshots[herzien.id]} /></ul>
        </ZijPaneel>
      )}
    </>
  );
}
