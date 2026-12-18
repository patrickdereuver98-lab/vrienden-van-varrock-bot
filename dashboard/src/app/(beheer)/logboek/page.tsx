import type { Metadata } from "next";

import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { toonTijd } from "@/lib/domein/tijd";
import { Zoekbalk } from "@/components/Zoekbalk";
import { eenVan, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Logboek" };

const NIVEAUS: Record<string, BadgeSoort> = { info: "neutraal", waarschuwing: "waarschuwing", fout: "fout" };

const VOORBEELDEN = [
  { filter: "niveau:fout", uitleg: "Alleen fouten" },
  { filter: "niveau:waarschuwing", uitleg: "Alleen waarschuwingen" },
  { filter: "bron:dashboard", uitleg: "Wat staff in het dashboard deed" },
  { filter: "bron:wom", uitleg: "Op bron (begin van de naam is genoeg)" },
];

export default async function LogboekPagina({ searchParams }: { searchParams: Promise<{ q?: string; niveau?: string; zoek?: string }> }) {
  await vereisBeheerder();
  const p = await searchParams;
  // Oude links met ?niveau= en ?zoek= blijven werken.
  const q = p.q ?? [p.zoek, p.niveau && `niveau:${p.niveau}`].filter(Boolean).join(" ");
  const zoek = parseZoek(q, ["niveau", "bron"]);
  const niveau = zoek.filters.niveau ? Object.keys(NIVEAUS).find((n) => eenVan(zoek.filters.niveau, n)) : undefined;
  const opgehaald = await data.logboek(300, niveau, zoek.tekst.join(" ") || undefined);
  const regels = opgehaald.filter((r) => eenVan(zoek.filters.bron, r.bron));
  return (
    <>
      <PaginaKop titel="Logboek" uitleg="Wat de bot deed (syncs, meldingen, fouten) en wie wat aanpaste in het dashboard." />
      <Zoekbalk pad="/logboek" q={q} placeholder="Zoek in berichten, bv. 429 niveau:fout" voorbeelden={VOORBEELDEN} />
      <Kaart>
        <Tabel koppen={["Wanneer", "Niveau", "Bron", "Bericht"]} leeg={!regels.length}>
          {regels.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap text-slate-400">{toonTijd(r.created_at, "seconden")}</td>
              <td><Badge soort={NIVEAUS[r.niveau]}>{r.niveau}</Badge></td>
              <td className="text-slate-400">{r.bron}</td>
              <td className="whitespace-pre-wrap">{r.bericht}</td>
            </tr>
          ))}
        </Tabel>
      </Kaart>
    </>
  );
}
