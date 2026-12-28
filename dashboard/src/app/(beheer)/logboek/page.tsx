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
const PER_BLADZIJDE = 25;
/** Leesbare namen voor velden in de details (de rest: underscores worden spaties). */
const VELDEN: Record<string, string> = {
  current_rank: "rank", joined_clan_at: "join-datum", manual_override: "rank vast", niveau_override: "niveau",
  event_staff_vanaf_rol: "staff-rol", member_id: "lid", main: "main",
};

type Params = { q?: string; niveau?: string; bron?: string; wie?: string; zoek?: string; periode?: string; blad?: string; regel?: string; inloggen?: string };
const NIVEAUS: Record<string, BadgeSoort> = { info: "neutraal", waarschuwing: "waarschuwing", fout: "fout" };

export default async function LogboekPagina({ searchParams }: { searchParams: Promise<Params> }) {
  await vereisBeheerder();
  const p = await searchParams;
  // Oude links met ?niveau= en ?zoek= blijven werken.
  const waarden = Object.fromEntries(Object.entries({ q: p.q ?? p.zoek, niveau: p.niveau, bron: p.bron, wie: p.wie, periode: p.periode, inloggen: p.inloggen })
    .filter(([, v]) => v)) as Record<string, string>;
  const zoek = parseZoek(zoekUitParams(waarden, FILTERS), FILTERS);
  const niveau = zoek.filters.niveau ? Object.keys(NIVEAUS).find((n) => eenVan(zoek.filters.niveau, n)) : undefined;
  const { bronnen, personen } = await data.logKeuzes();
  // Alles filtert in de database, zodat je ook oudere regels vindt. Staat iemand niet in het menu, dan telt de naam zoals hij is.
  const kies = (filter: string[] | undefined, bekend: string[], ruw?: string) => {
    if (!filter?.length) return undefined;
    // Precies deze naam gaat voor: "Jan" is niet ook "Janneke".
    const precies = bekend.filter((x) => filter.some((f) => normaliseer(f) === normaliseer(x)));
    const passend = precies.length ? precies : bekend.filter((x) => eenVan(filter, x));
    return passend.length ? passend : [ruw ?? filter[0]];
  };
  const bladzijde = Math.max(1, Math.floor(Number(p.blad)) || 1);
  const [{ regels: opgehaald, meer }, gelinkt] = await Promise.all([
    data.logboek({
      niveau, zoek: zoek.tekst.join(" ") || undefined, sinds: periodeSinds(p.periode),
      bron: kies(zoek.filters.bron, bronnen, p.bron), wie: kies(zoek.filters.wie, personen, p.wie),
      inloggen: p.inloggen === "ja" || !!zoek.tekst.length,
    }, bladzijde, PER_BLADZIJDE),
    p.regel ? data.logRegel(p.regel) : null,
  ]);
  // Een link naar een regel die al verder weg staat: die komt dan bovenaan.
  const regels = gelinkt && bladzijde === 1 && !opgehaald.some((r) => r.id === gelinkt.id) ? [gelinkt, ...opgehaald] : opgehaald;
  const blad = (n: number) => `/logboek?${new URLSearchParams({ ...waarden, ...(n > 1 ? { blad: String(n) } : {}) })}`;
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
        {(meer || bladzijde > 1) && (
          <nav aria-label="Bladeren" className="mt-4 flex items-center justify-center gap-3 text-sm text-tekst-2">
            {bladzijde > 1 && <SnelLink href={blad(bladzijde - 1)} className="knop-secundair">Nieuwer</SnelLink>}
            <span>Bladzijde {bladzijde}</span>
            {meer && <SnelLink href={blad(bladzijde + 1)} className="knop-secundair">Ouder</SnelLink>}
          </nav>
        )}
      </Kaart>
    </>
  );
}
