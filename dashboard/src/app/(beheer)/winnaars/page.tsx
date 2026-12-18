import type { Metadata } from "next";

import { Zoekbalk } from "@/components/Zoekbalk";
import { Kaart, PaginaKop, Tabel } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { hallOfFame } from "@/lib/domein/leaderboard";
import { formatteerGetal, metricLabel } from "@/lib/domein/osrs";
import { toonTijd } from "@/lib/domein/tijd";
import { bevatAlles, eenVan, getalPast, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Winnaars" };

const MEDAILLE: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };
export default async function WinnaarsPagina({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; plek?: string; soort?: string }> }) {
  await vereisBeheerder();
  const ruw = await searchParams;
  // Oude links met ?soort=BOTW blijven werken.
  const p = { ...ruw, type: ruw.type ?? (ruw.soort && ruw.soort !== "Alles" ? ruw.soort : undefined), soort: undefined };
  const q = zoekUitParams(p, ["type", "plek"]);
  const waarden = Object.fromEntries(Object.entries(p).filter(([, v]) => v)) as Record<string, string>;
  const zoek = parseZoek(q, ["type", "doel", "plek"]);
  const f = zoek.filters;
  const alle = await data.winnaars();
  const winnaars = alle
    .filter((w) => bevatAlles(zoek.tekst, [w.rsn, w.event_titel, w.metric, metricLabel(w.metric)])
      && eenVan(f.type, w.event_type)
      && (!f.doel || f.doel.every((d) => bevatAlles([d], [w.metric, metricLabel(w.metric)])))
      && (!f.plek || f.plek.every((d) => getalPast(d, w.positie))))
    .sort((a, b) => b.geeindigd_op.localeCompare(a.geeindigd_op) || a.positie - b.positie);

  return (
    <>
      <PaginaKop titel="Winnaars" uitleg="Hall of fame en de volledige geschiedenis van BOTW en SOTW (top 3 per event). In Discord: /top." />
      <Zoekbalk placeholder="Zoek op RSN, event of boss" waarden={waarden} aantal={winnaars.length}
        totaal={alle.length} eenheid="podiumplekken" filters={[
          { naam: "type", label: "Soort", opties: [{ waarde: "BOTW", label: "Boss of the Week" }, { waarde: "SOTW", label: "Skill of the Week" }] },
          { naam: "plek", label: "Plek", opties: [{ waarde: "1", label: "🥇 Alleen winnaars" }, { waarde: "<=3", label: "Top 3" }] },
        ]} />
      <div className="grid gap-6 xl:grid-cols-3">
        <Kaart titel="Hall of fame">
          <Tabel koppen={["#", "RSN", "Winsten", "Podiums"]} leeg={!winnaars.length}>
            {hallOfFame(winnaars).map((r) => (
              <tr key={r.rsn}>
                <td>{MEDAILLE[r.positie] ?? r.positie}</td><td className="font-medium">{r.rsn}</td>
                <td>{r.winsten}</td><td>{r.podiums}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
        <Kaart titel="Geschiedenis" className="xl:col-span-2">
          <Tabel koppen={["Einde", "Event", "Doel", "Plek", "RSN", "Score"]} leeg={!winnaars.length}>
            {winnaars.map((w, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap text-slate-400">{toonTijd(w.geeindigd_op, "datum")}</td>
                <td><span className="text-xs text-slate-400">[{w.event_type}]</span> {w.event_titel}</td>
                <td>{metricLabel(w.metric)}</td><td>{MEDAILLE[w.positie] ?? w.positie}</td>
                <td className="font-medium">{w.rsn}</td>
                <td>{formatteerGetal(w.gained)} {w.event_type === "BOTW" ? "kills" : "XP"}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      </div>
    </>
  );
}
