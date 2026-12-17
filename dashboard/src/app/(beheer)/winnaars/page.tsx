import type { Metadata } from "next";
import Link from "next/link";

import { Kaart, PaginaKop, Tabel } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { hallOfFame } from "@/lib/domein/leaderboard";
import { formatteerGetal, metricLabel } from "@/lib/domein/osrs";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Winnaars" };

const MEDAILLE: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };
const FILTERS = ["Alles", "BOTW", "SOTW"];

export default async function WinnaarsPagina({ searchParams }: { searchParams: Promise<{ soort?: string }> }) {
  await vereisBeheerder();
  const { soort = "Alles" } = await searchParams;
  const alle = await data.winnaars();
  const winnaars = alle
    .filter((w) => soort === "Alles" || w.event_type === soort)
    .sort((a, b) => b.geeindigd_op.localeCompare(a.geeindigd_op) || a.positie - b.positie);

  return (
    <>
      <PaginaKop titel="Winnaars" uitleg="Hall of fame en de volledige geschiedenis van BOTW en SOTW (top 3 per event). In Discord: /leaderboard.">
        <div className="flex gap-1">
          {FILTERS.map((f) => (
            <Link key={f} href={f === "Alles" ? "/winnaars" : `/winnaars?soort=${f}`}
              className={`rounded-md px-3 py-1.5 text-sm ${soort === f ? "bg-goud/15 text-goud-licht" : "text-slate-300 hover:bg-white/5"}`}>
              {f}
            </Link>
          ))}
        </div>
      </PaginaKop>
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
