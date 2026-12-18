import type { Metadata } from "next";

import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { toonTijd } from "@/lib/domein/tijd";
import { Zoekbalk } from "@/components/Zoekbalk";
import { eenVan, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Logboek" };

const NIVEAUS: Record<string, BadgeSoort> = { info: "neutraal", waarschuwing: "waarschuwing", fout: "fout" };

export default async function LogboekPagina({ searchParams }: { searchParams: Promise<{ q?: string; niveau?: string; bron?: string; zoek?: string }> }) {
  await vereisBeheerder();
  const p = await searchParams;
  // Oude links met ?niveau= en ?zoek= blijven werken.
  const waarden = Object.fromEntries(Object.entries({ q: p.q ?? p.zoek, niveau: p.niveau, bron: p.bron })
    .filter(([, v]) => v)) as Record<string, string>;
  const zoek = parseZoek(zoekUitParams(waarden, ["niveau", "bron"]), ["niveau", "bron"]);
  const niveau = zoek.filters.niveau ? Object.keys(NIVEAUS).find((n) => eenVan(zoek.filters.niveau, n)) : undefined;
  const [opgehaald, bronnen] = await Promise.all([
    data.logboek(300, niveau, zoek.tekst.join(" ") || undefined), data.logBronnen()]);
  const regels = opgehaald.filter((r) => eenVan(zoek.filters.bron, r.bron));
  return (
    <>
      <PaginaKop titel="Logboek" uitleg="Wat de bot deed (syncs, meldingen, fouten) en wie wat aanpaste in het dashboard." />
      <Zoekbalk placeholder="Zoek in berichten" waarden={waarden} aantal={regels.length}
        eenheid="regels" filters={[
          { naam: "niveau", label: "Niveau", opties: [
            { waarde: "fout", label: "Fouten" }, { waarde: "waarschuwing", label: "Waarschuwingen" }, { waarde: "info", label: "Info" }] },
          { naam: "bron", label: "Bron", opties: bronnen.map((b) => ({ waarde: b, label: b })) },
        ]} />
      <Kaart>
        <Tabel koppen={["Wanneer", "Niveau", "Bron", "Bericht"]} leeg={!regels.length}
          leegTekst="Geen logregels gevonden. Pas je zoekopdracht aan; de bot schrijft hier fouten en belangrijke acties.">
          {regels.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap text-tekst-2">{toonTijd(r.created_at, "seconden")}</td>
              <td><Badge soort={NIVEAUS[r.niveau]}>{r.niveau}</Badge></td>
              <td className="text-tekst-2">{r.bron}</td>
              <td className="whitespace-pre-wrap">{r.bericht}</td>
            </tr>
          ))}
        </Tabel>
      </Kaart>
    </>
  );
}
