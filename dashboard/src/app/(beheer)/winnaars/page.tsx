import type { Metadata } from "next";

import { Zoekbalk } from "@/components/Zoekbalk";
import { Kaart, PaginaKop, Tabel } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { hallOfFame } from "@/lib/domein/leaderboard";
import { formatteerGetal, metricLabel } from "@/lib/domein/osrs";
import { toonTijd } from "@/lib/domein/tijd";
import { bevatAlles, eenVan, getalPast, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Winnaars" };

const MEDAILLE: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };
const VOORBEELDEN = [
  { filter: "type:botw", uitleg: "Alleen Boss of the Week" },
  { filter: "type:sotw", uitleg: "Alleen Skill of the Week" },
  { filter: "plek:1", uitleg: "Alleen winnaars; plek:<=3 voor het podium" },
  { filter: "doel:zulrah", uitleg: "Op boss of skill" },
];

export default async function WinnaarsPagina({ searchParams }: { searchParams: Promise<{ q?: string; soort?: string }> }) {
  await vereisBeheerder();
  const p = await searchParams;
  // Oude links met ?soort=BOTW blijven werken.
  const q = p.q ?? (p.soort && p.soort !== "Alles" ? `type:${p.soort.toLowerCase()}` : "");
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
      <Zoekbalk pad="/winnaars" q={q} placeholder="Zoek op RSN, event of boss, bv. zezima type:botw" voorbeelden={VOORBEELDEN} />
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
