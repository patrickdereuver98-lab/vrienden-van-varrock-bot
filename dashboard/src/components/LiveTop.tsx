import { eenheid, liveKop, type LiveStand } from "@/lib/domein/events";
import { formatteerGetal } from "@/lib/domein/osrs";
import { geleden } from "@/lib/domein/tijd";

import { Plek } from "./ui";


/** Dezelfde live top als het bericht in Discord (alleen leden met voortgang, max 10). */
export function LiveTop({ type, metric, stand, bijgewerkt }: { type: string; metric: string; stand: LiveStand | null; bijgewerkt: string | null }) {
  if (!stand) {
    return <p className="text-sm text-tekst-3">De bot haalt de eerste stand binnen een minuut na de start op.</p>;
  }
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2 text-hulp text-tekst-3">
        <span className="font-medium text-tekst-2">{liveKop(stand.regels.length)}</span>
        <span>bijgewerkt {geleden(bijgewerkt)}</span>
      </div>
      {stand.regels.length ? (
        <ol className="divide-y divide-paneel-rand/60 text-sm tabular-nums">
          {stand.regels.map((r) => (
            <li key={`${r.positie}-${r.rsn}`} className="flex items-center justify-between gap-3 py-1.5">
              <span className="flex min-w-0 items-center gap-2">
                <Plek positie={r.positie} />
                <span className="truncate font-medium text-white">{r.rsn}</span>
              </span>
              <span className="shrink-0 text-tekst-2">{formatteerGetal(r.gained)} {eenheid(type, metric)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-tekst-3">Nog niemand heeft voortgang geboekt.</p>
      )}
    </div>
  );
}
