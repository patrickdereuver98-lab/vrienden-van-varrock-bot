import { eenheid, liveKop, type LiveStand } from "@/lib/domein/events";
import { formatteerGetal } from "@/lib/domein/osrs";
import { geleden } from "@/lib/domein/tijd";

const MEDAILLE: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };

/** Dezelfde live top als het bericht in Discord (alleen leden met voortgang, max 10). */
export function LiveTop({ type, stand, bijgewerkt }: { type: string; stand: LiveStand | null; bijgewerkt: string | null }) {
  if (!stand) {
    return <p className="text-sm text-tekst-3">De bot haalt de eerste stand binnen een minuut na de start op.</p>;
  }
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2 text-xs text-tekst-3">
        <span className="font-medium uppercase tracking-wide text-tekst-2">{liveKop(stand.regels.length)}</span>
        <span>bijgewerkt {geleden(bijgewerkt)}</span>
      </div>
      {stand.regels.length ? (
        <ol className="divide-y divide-paneel-rand/60 text-sm tabular-nums">
          {stand.regels.map((r) => (
            <li key={`${r.positie}-${r.rsn}`} className="flex items-center justify-between gap-3 py-1.5">
              <span className="flex min-w-0 items-center gap-2">
                <span className="w-6 shrink-0 text-center text-tekst-3">{MEDAILLE[r.positie] ?? `${r.positie}.`}</span>
                <span className="truncate font-medium text-white">{r.rsn}</span>
              </span>
              <span className="shrink-0 text-tekst-2">{formatteerGetal(r.gained)} {eenheid(type)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-tekst-3">Nog niemand heeft voortgang geboekt.</p>
      )}
    </div>
  );
}
