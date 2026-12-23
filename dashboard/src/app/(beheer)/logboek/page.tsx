import type { Metadata } from "next";

import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { LOG_PERIODES, detailRegels, periodeSinds } from "@/lib/domein/logboek";
import { toonTijd } from "@/lib/domein/tijd";
import { Zoekbalk } from "@/components/Zoekbalk";
import { SnelLink } from "@/components/SnelLink";
import { eenVan, normaliseer, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Logboek" };

const FILTERS = ["niveau", "bron", "wie"];
const INLOGREGEL = /^(Ingelogd|Uitgelogd)/;
const STAP = 300;
const MAX = 3000;
/** Leesbare namen voor velden in de details (de rest: underscores worden spaties). */
const VELDEN: Record<string, string> = {
  current_rank: "rank", joined_clan_at: "join-datum", manual_override: "rank vast", niveau_override: "niveau",
  event_staff_vanaf_rol: "staff-rol", member_id: "lid", main: "main",
};

type Params = { q?: string; niveau?: string; bron?: string; wie?: string; zoek?: string; periode?: string; aantal?: string; regel?: string; inloggen?: string };
const NIVEAUS: Record<string, BadgeSoort> = { info: "neutraal", waarschuwing: "waarschuwing", fout: "fout" };

export default async function LogboekPagina({ searchParams }: { searchParams: Promise<Params> }) {
  await vereisBeheerder();
  const p = await searchParams;
  // Oude links met ?niveau= en ?zoek= blijven werken.
  const waarden = Object.fromEntries(Object.entries({ q: p.q ?? p.zoek, niveau: p.niveau, bron: p.bron, wie: p.wie, periode: p.periode, inloggen: p.inloggen })
    .filter(([, v]) => v)) as Record<string, string>;
  const aantal = Math.min(MAX, Math.max(STAP, Math.round(Number(p.aantal) / STAP) * STAP || STAP));
  const zoek = parseZoek(zoekUitParams(waarden, FILTERS), FILTERS);
  const niveau = zoek.filters.niveau ? Object.keys(NIVEAUS).find((n) => eenVan(zoek.filters.niveau, n)) : undefined;
  // Eén persoon gekozen: dan filtert de database, zodat je ook oudere acties van die persoon ziet.
  const gekozen = zoek.filters.wie?.length === 1 ? zoek.filters.wie[0] : null;
  const keuzes = data.logKeuzes();
  const haal = (wie?: string) => data.logboek(aantal, niveau, zoek.tekst.join(" ") || undefined, wie, periodeSinds(p.periode));
  const [{ bronnen, personen }, opgehaald] = await Promise.all([
    keuzes, gekozen ? keuzes.then((k) => haal(k.personen.find((x) => normaliseer(x) === gekozen))) : haal(),
  ]);
  const meer = opgehaald.length === aantal && aantal < MAX
    ? `/logboek?${new URLSearchParams({ ...waarden, aantal: String(aantal + STAP) })}` : null;
  // In- en uitloggen is ruis; een link naar zo'n regel of het filter laat ze wel zien.
  const toonInloggen = p.inloggen === "ja" || !!zoek.tekst.length;
  const regels = opgehaald.filter((r) => eenVan(zoek.filters.bron, r.bron) && eenVan(zoek.filters.wie, r.door ?? "")
    && (toonInloggen || String(r.id) === p.regel || !INLOGREGEL.test(r.bericht)));
  return (
    <>
      <PaginaKop titel="Logboek" uitleg="Wie wat deed in het dashboard (ook inloggen), wat de bot deed (syncs, meldingen) en wat er misging." />
      <Zoekbalk placeholder="Zoek in berichten" waarden={waarden} aantal={regels.length}
        eenheid="regels" filters={[
          { naam: "niveau", label: "Niveau", opties: [
            { waarde: "fout", label: "Fouten" }, { waarde: "waarschuwing", label: "Waarschuwingen" }, { waarde: "info", label: "Info" }] },
          { naam: "bron", label: "Bron", opties: bronnen.map((b) => ({ waarde: b, label: b })) },
          { naam: "wie", label: "Wie", opties: personen.map((p) => ({ waarde: p, label: p })) },
          { naam: "periode", label: "Periode", opties: Object.entries(LOG_PERIODES).map(([k, v]) => ({ waarde: k, label: v.label })) },
          { naam: "inloggen", label: "Inloggen", opties: [{ waarde: "ja", label: "Ook in- en uitloggen" }] },
        ]} />
      <Kaart>
        <Tabel kort="log" koppen={["Wanneer", "Wie", "Niveau", "Bron", "Bericht"]} leeg={!regels.length}
          leegTekst="Geen logregels gevonden. Pas je zoekopdracht aan; de bot schrijft hier fouten en belangrijke acties.">
          {regels.map((r) => (
            <tr key={r.id} id={`regel-${r.id}`} className={`scroll-mt-28 ${String(r.id) === p.regel ? "bg-goud-zacht" : ""}`}>
              <td className="whitespace-nowrap text-tekst-2">{toonTijd(r.created_at, "seconden")}</td>
              <td className="whitespace-nowrap">{r.door ?? <span className="text-tekst-3">{r.bron === "bot" ? "bot" : "—"}</span>}</td>
              <td><Badge soort={NIVEAUS[r.niveau]}>{r.niveau}</Badge></td>
              <td className="text-tekst-2">{r.bron}</td>
              <td className="whitespace-pre-wrap">
                {r.bericht}
                {r.details && Object.keys(r.details).length > 0 && (
                  <details open={String(r.id) === p.regel} className="mt-1 text-hulp text-tekst-3">
                    <summary className="cursor-pointer hover:text-tekst">Details</summary>
                    <ul className="mt-1 space-y-0.5">{detailRegels(r.details, VELDEN).map((d, i) => <li key={i}>{d}</li>)}</ul>
                  </details>
                )}
              </td>
            </tr>
          ))}
        </Tabel>
        {meer && (
          <div className="mt-4 text-center">
            <SnelLink href={meer} scroll={false} className="knop-secundair">Meer laden</SnelLink>
          </div>
        )}
        {!meer && opgehaald.length >= MAX && (
          <p className="mt-4 text-center text-hulp text-tekst-3">Je ziet de nieuwste {MAX} regels. Kies een periode of zoek om verder terug te kijken.</p>
        )}
      </Kaart>
    </>
  );
}
