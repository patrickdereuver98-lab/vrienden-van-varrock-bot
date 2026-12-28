"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState, useTransition, type ReactNode } from "react";

import { spelerStats } from "@/lib/acties-wom";
import type { SpelerStats } from "@/lib/domein/speler";
import { icoonUrl } from "@/lib/domein/wiki";

const getal = (n: number) => new Intl.NumberFormat("nl-NL").format(n);

function Tegel({ label, waarde }: { label: string; waarde: ReactNode }) {
  return (
    <div className="rounded-lg border border-paneel-rand bg-paneel-hoog px-3 py-2">
      <div className="text-hulp text-tekst-3">{label}</div>
      <div className="text-lg font-semibold tabular-nums text-tekst">{waarde}</div>
    </div>
  );
}

export type BekendeStats = { combat: number; totaal: number; ehb: number; ehp: number | null; raids: number | null };

/** Stats van een lid: eerst wat de bot al weet, daarna live van Wise Old Man (skills en top 5 bosses). */
export function LidStats({ rsn, bekend, xp30 }: { rsn: string; bekend: BekendeStats | null; xp30: number | null }) {
  const [stats, setStats] = useState<SpelerStats | null>(null);
  const [fout, setFout] = useState<string | null>(null);
  const [laden, start] = useTransition();

  useEffect(() => {
    let actueel = true; // een traag antwoord voor een vorig lid mag dit lid niet overschrijven
    start(async () => {
      setStats(null);
      setFout(null);
      const res = await spelerStats(rsn);
      if (!actueel) return;
      setStats(res.stats ?? null);
      setFout(res.fout ?? null);
    });
    return () => { actueel = false; };
  }, [rsn]);

  const combat = stats?.combat ?? bekend?.combat ?? 0;
  const totaal = stats?.totaal ?? bekend?.totaal ?? 0;
  const ehp = stats?.ehp ?? bekend?.ehp ?? null;
  const ehb = stats?.ehb ?? bekend?.ehb ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tegel label="Combat" waarde={combat || "—"} />
        <Tegel label="Totaal level" waarde={totaal ? getal(totaal) : "—"} />
        <Tegel label="EHP" waarde={ehp != null ? getal(ehp) : "—"} />
        <Tegel label="EHB" waarde={ehb != null ? getal(ehb) : "—"} />
        <Tegel label="Raids-KC" waarde={bekend?.raids != null ? getal(bekend.raids) : "—"} />
        <Tegel label="XP in 30 dagen" waarde={xp30 != null ? getal(xp30) : "—"} />
      </div>
      {laden && <p className="flex items-center gap-2 text-sm text-tekst-3"><Loader2 aria-hidden className="size-4 animate-spin" />Stats ophalen bij Wise Old Man…</p>}
      {fout && <p className="text-sm text-let-op">{fout}</p>}
      {stats && (
        <div className="grid gap-4">
          <section aria-label="Skills">
            <h4 className="mb-2 text-sm font-medium text-tekst">Skills</h4>
            <ul className="grid grid-cols-4 gap-1">
              {stats.skills.map((s) => (
                <li key={s.skill} title={s.label}
                  className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1 text-sm tabular-nums ${s.level >= 99 ? "border-merk/40 bg-goud-zacht text-merk" : "border-paneel-rand bg-paneel-hoog text-tekst"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- klein wiki-icoon */}
                  <img src={icoonUrl(`${s.label} icon.png`) ?? undefined} alt={s.label} loading="lazy" className="size-4 object-contain" />
                  <span>{s.level}</span>
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="Top 5 bosses">
            <h4 className="mb-2 text-sm font-medium text-tekst">Top 5 bosses</h4>
            {stats.topBosses.length ? (
              <ol className="flex flex-col gap-1">
                {stats.topBosses.map((b, i) => (
                  <li key={b.boss} className="flex items-baseline justify-between gap-2 rounded-md bg-paneel-hoog px-2 py-1 text-sm">
                    <span className="truncate"><span className="text-tekst-3">{i + 1}.</span> {b.label}</span>
                    <span className="tabular-nums text-tekst">{getal(b.kc)}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="text-sm text-tekst-3">Nog geen boss-KC.</p>}
          </section>
          {stats.bijgewerkt && (
            <p className="text-hulp text-tekst-3">Bijgewerkt bij Wise Old Man {new Date(stats.bijgewerkt).toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" })}.</p>
          )}
        </div>
      )}
    </div>
  );
}
