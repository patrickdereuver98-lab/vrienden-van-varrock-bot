import type { Metadata } from "next";

import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Logboek" };

const NIVEAUS: Record<string, BadgeSoort> = { info: "neutraal", waarschuwing: "waarschuwing", fout: "fout" };

export default async function LogboekPagina({ searchParams }: { searchParams: Promise<{ niveau?: string; zoek?: string }> }) {
  await vereisBeheerder();
  const { niveau = "", zoek = "" } = await searchParams;
  const regels = await data.logboek(300, NIVEAUS[niveau] ? niveau : undefined, zoek.trim() || undefined);
  return (
    <>
      <PaginaKop titel="Logboek" uitleg="Wat de bot deed (syncs, meldingen, fouten) en wie wat aanpaste in het dashboard." />
      <form className="mb-4 flex flex-wrap gap-3">
        <select name="niveau" defaultValue={niveau} className="veld max-w-48">
          <option value="">Alle niveaus</option>
          {Object.keys(NIVEAUS).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <input name="zoek" defaultValue={zoek} placeholder="Zoeken" className="veld max-w-xs" />
        <button className="rounded-md border border-paneel-rand px-4 py-2 text-sm hover:border-goud">Filteren</button>
      </form>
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
