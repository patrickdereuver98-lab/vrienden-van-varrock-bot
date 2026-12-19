import type { Metadata } from "next";

import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { toonTijd } from "@/lib/domein/tijd";
import { Zoekbalk } from "@/components/Zoekbalk";
import { eenVan, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Logboek" };

const FILTERS = ["niveau", "bron", "wie"];
const NIVEAUS: Record<string, BadgeSoort> = { info: "neutraal", waarschuwing: "waarschuwing", fout: "fout" };

export default async function LogboekPagina({ searchParams }: { searchParams: Promise<{ q?: string; niveau?: string; bron?: string; wie?: string; zoek?: string }> }) {
  await vereisBeheerder();
  const p = await searchParams;
  // Oude links met ?niveau= en ?zoek= blijven werken.
  const waarden = Object.fromEntries(Object.entries({ q: p.q ?? p.zoek, niveau: p.niveau, bron: p.bron, wie: p.wie })
    .filter(([, v]) => v)) as Record<string, string>;
  const zoek = parseZoek(zoekUitParams(waarden, FILTERS), FILTERS);
  const niveau = zoek.filters.niveau ? Object.keys(NIVEAUS).find((n) => eenVan(zoek.filters.niveau, n)) : undefined;
  const [bronnen, personen] = await Promise.all([data.logBronnen(), data.logPersonen()]);
  // Eén persoon gekozen: dan filtert de database, zodat je ook oudere acties van die persoon ziet.
  const gekozen = zoek.filters.wie?.length === 1 ? zoek.filters.wie[0].toLowerCase() : null;
  const wie = gekozen ? personen.find((p) => p.toLowerCase() === gekozen) : undefined;
  const opgehaald = await data.logboek(300, niveau, zoek.tekst.join(" ") || undefined, wie);
  const regels = opgehaald.filter((r) => eenVan(zoek.filters.bron, r.bron) && eenVan(zoek.filters.wie, r.door ?? ""));
  return (
    <>
      <PaginaKop titel="Logboek" uitleg="Wie wat deed in het dashboard (ook inloggen), wat de bot deed (syncs, meldingen) en wat er misging." />
      <Zoekbalk placeholder="Zoek in berichten" waarden={waarden} aantal={regels.length}
        eenheid="regels" filters={[
          { naam: "niveau", label: "Niveau", opties: [
            { waarde: "fout", label: "Fouten" }, { waarde: "waarschuwing", label: "Waarschuwingen" }, { waarde: "info", label: "Info" }] },
          { naam: "bron", label: "Bron", opties: bronnen.map((b) => ({ waarde: b, label: b })) },
          { naam: "wie", label: "Wie", opties: personen.map((p) => ({ waarde: p, label: p })) },
        ]} />
      <Kaart>
        <Tabel koppen={["Wanneer", "Wie", "Niveau", "Bron", "Bericht"]} leeg={!regels.length}
          leegTekst="Geen logregels gevonden. Pas je zoekopdracht aan; de bot schrijft hier fouten en belangrijke acties.">
          {regels.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap text-tekst-2">{toonTijd(r.created_at, "seconden")}</td>
              <td className="whitespace-nowrap">{r.door ?? <span className="text-tekst-3">{r.bron === "bot" ? "bot" : "—"}</span>}</td>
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
