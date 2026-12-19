"use client";

import { Loader2, X } from "lucide-react";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { NIVEAU_LABEL, NiveauBadge } from "@/components/Niveau";
import { zetNiveau } from "@/lib/acties";
import { spelerStats } from "@/lib/acties-wom";
import type { SpelerStats } from "@/lib/domein/speler";
import type { Niveau } from "@/lib/domein/teamindeling";
import { icoonUrl } from "@/lib/domein/wiki";

export type PopupLid = {
  member_id: string; rsn: string; rank: string | null; niveau: Niveau; berekend: Niveau; reden: string; eigen: Niveau | null;
  combat: number; totaal: number; ehb: number; ehp: number | null; raids: number | null;
  /** Eerdere RSN's, nieuwste eerst; `tot` = wanneer de naam veranderde. */
  eerdereNamen?: { naam: string; tot: string }[];
};

const getal = (n: number) => new Intl.NumberFormat("nl-NL").format(n);

function Tegel({ label, waarde }: { label: string; waarde: ReactNode }) {
  return (
    <div className="rounded-lg border border-paneel-rand bg-black/20 px-3 py-2">
      <div className="text-hulp text-tekst-3">{label}</div>
      <div className="text-lg font-semibold tabular-nums text-white">{waarde}</div>
    </div>
  );
}

/**
 * Naam van een lid als knop; klikken opent een popup met de stats (live van Wise Old Man:
 * skills, EHP/EHB, top 5 bosses) en het niveau, dat staff hier ook zelf kan overrulen.
 */
export function LidPopup({ lid, children }: { lid: PopupLid; children: ReactNode }) {
  const dialoog = useRef<HTMLDialogElement>(null);
  const titel = useId();
  const [stats, setStats] = useState<SpelerStats | null>(null);
  const [fout, setFout] = useState<string | null>(null);
  const [laden, start] = useTransition();

  const open = () => {
    dialoog.current?.showModal();
    if (stats || laden) return;
    start(async () => {
      const res = await spelerStats(lid.rsn);
      setStats(res.stats ?? null);
      setFout(res.fout ?? null);
    });
  };

  const combat = stats?.combat ?? lid.combat;
  const totaal = stats?.totaal ?? lid.totaal;
  const ehp = stats?.ehp ?? lid.ehp;
  const ehb = stats?.ehb ?? lid.ehb;

  return (
    <>
      <button type="button" onClick={open} aria-haspopup="dialog" className="text-left font-medium text-goud-licht hover:underline">
        {children}
      </button>
      <dialog ref={dialoog} aria-labelledby={titel}
        className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl border border-paneel-rand bg-paneel-hoog p-0 text-left text-tekst shadow-2xl backdrop:bg-black/70"
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-paneel-rand bg-paneel-hoog px-5 py-4">
          <div>
            <h2 id={titel} className="text-lg font-semibold text-white">{stats?.naam || lid.rsn}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-tekst-2">
              <NiveauBadge niveau={lid.niveau} eigen={!!lid.eigen} />
              {lid.rank && <span>{lid.rank}</span>}
            </div>
            {lid.eerdereNamen?.length ? (
              <p className="mt-1 text-hulp text-tekst-3">
                Eerder: {lid.eerdereNamen.map((n) => `${n.naam} (tot ${new Date(n.tot).toLocaleDateString("nl-NL", { dateStyle: "medium", timeZone: "Europe/Amsterdam" })})`).join(", ")}
              </p>
            ) : null}
          </div>
          <button type="button" onClick={() => dialoog.current?.close()} aria-label="Sluiten"
            className="rounded-lg p-2 text-tekst-3 hover:bg-white/5 hover:text-white"><X aria-hidden className="size-5" /></button>
        </header>

        <div className="flex flex-col gap-5 px-5 py-4">
          <section className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Tegel label="Combat" waarde={combat || "—"} />
            <Tegel label="Totaal level" waarde={totaal ? getal(totaal) : "—"} />
            <Tegel label="EHP" waarde={ehp != null ? getal(ehp) : "—"} />
            <Tegel label="EHB" waarde={getal(ehb)} />
            <Tegel label="Raids-KC" waarde={lid.raids != null ? getal(lid.raids) : "—"} />
          </section>

          {laden && <p className="flex items-center gap-2 text-sm text-tekst-3"><Loader2 aria-hidden className="size-4 animate-spin" />Stats ophalen bij Wise Old Man…</p>}
          {fout && <p className="text-sm text-let-op">{fout}</p>}

          {stats && (
            <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_14rem]">
              <section aria-label="Skills">
                <h3 className="mb-2 text-sm font-medium text-white">Skills</h3>
                <ul className="grid grid-cols-3 gap-1">
                  {stats.skills.map((s) => (
                    <li key={s.skill} title={s.label}
                      className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1 text-sm tabular-nums ${s.level >= 99 ? "border-goud/50 bg-goud/10 text-goud-licht" : "border-paneel-rand bg-black/20 text-tekst"}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- klein wiki-icoon */}
                      <img src={icoonUrl(`${s.label} icon.png`) ?? undefined} alt={s.label} loading="lazy" className="size-4 object-contain" />
                      <span>{s.level}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <section aria-label="Top 5 bosses">
                <h3 className="mb-2 text-sm font-medium text-white">Top 5 bosses</h3>
                {stats.topBosses.length ? (
                  <ol className="flex flex-col gap-1">
                    {stats.topBosses.map((b, i) => (
                      <li key={b.boss} className="flex items-baseline justify-between gap-2 rounded-md bg-black/20 px-2 py-1 text-sm">
                        <span className="truncate"><span className="text-tekst-3">{i + 1}.</span> {b.label}</span>
                        <span className="tabular-nums text-white">{getal(b.kc)}</span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="text-sm text-tekst-3">Nog geen boss-KC.</p>}
              </section>
            </div>
          )}

          <section className="rounded-lg border border-paneel-rand p-3">
            <h3 className="text-sm font-medium text-white">Niveau voor de bingo</h3>
            <p className="mt-1 text-hulp text-tekst-3">
              Berekend: {NIVEAU_LABEL[lid.berekend]} ({lid.reden}).{lid.eigen ? ` Staff heeft ${NIVEAU_LABEL[lid.eigen]} ingesteld.` : ""}
            </p>
            <ActieFormulier actie={zetNiveau} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="member_id" value={lid.member_id} />
              <input type="hidden" name="rsn" value={lid.rsn} />
              <div>
                <label className="label" htmlFor={`${titel}-niveau`}>Eigen niveau</label>
                <select id={`${titel}-niveau`} name="niveau_override" defaultValue={lid.eigen ?? ""} className="veld w-56">
                  <option value="">Automatisch ({NIVEAU_LABEL[lid.berekend]})</option>
                  <option value="beginner">Beginner</option>
                  <option value="midgame">Midgame</option>
                  <option value="endgame">Endgame</option>
                </select>
              </div>
              <Knop variant="secundair">Opslaan</Knop>
            </ActieFormulier>
          </section>
          {stats?.bijgewerkt && (
            <p className="text-hulp text-tekst-3">Stats van Wise Old Man, bijgewerkt {new Date(stats.bijgewerkt).toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" })}.</p>
          )}
        </div>
      </dialog>
    </>
  );
}
