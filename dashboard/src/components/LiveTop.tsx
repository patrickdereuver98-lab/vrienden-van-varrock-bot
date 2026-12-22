import { eenheid, liveKop, type LiveStand } from "@/lib/domein/events";
import { formatteerGetal } from "@/lib/domein/osrs";
import { geleden } from "@/lib/domein/tijd";

import { Plek } from "./ui";

const VLAK: Record<string, string> = { BOTW: "bg-soort-botw", SOTW: "bg-soort-sotw", LOS: "bg-soort-los" };


/** Dezelfde live top als het bericht in Discord (alleen leden met voortgang, max 10). */
export function LiveTop({ type, metric, stand, bijgewerkt }: { type: string; metric: string; stand: LiveStand | null; bijgewerkt: string | null }) {
  if (!stand) {
    return <p className="text-sm text-tekst-3">De bot haalt de eerste stand binnen een minuut na de start op.</p>;
  }
  const hoogste = Math.max(1, ...stand.regels.map((r) => r.gained));
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2 text-hulp text-tekst-3">
        <span className="font-medium text-tekst-2">{liveKop(stand.regels.length)}</span>
        <span>bijgewerkt {geleden(bijgewerkt)}</span>
      </div>
      {stand.regels.length ? (
        <ol className="divide-y divide-paneel-rand/60 text-sm tabular-nums">
          {stand.regels.map((r) => (
            <li key={`${r.positie}-${r.rsn}`} className="flex items-center gap-3 py-2">
              <span className="flex w-36 min-w-0 shrink-0 items-center gap-2 sm:w-48">
                <Plek positie={r.positie} />
                <span className="truncate font-medium text-tekst">{r.rsn}</span>
              </span>
              <span aria-hidden className="min-w-0 flex-1">
                <span className={`block h-6 rounded-md ${VLAK[type] ?? VLAK.LOS} ${r.positie === 1 ? "" : "opacity-55"}`}
                  style={{ width: `${Math.max(2, (r.gained / hoogste) * 100)}%` }} />
              </span>
              <span className="w-24 shrink-0 text-right font-semibold text-tekst">{formatteerGetal(r.gained)} {eenheid(type, metric)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-tekst-3">Nog niemand heeft voortgang geboekt.</p>
      )}
    </div>
  );
}
