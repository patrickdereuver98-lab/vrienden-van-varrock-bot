import { CheckCircle2 } from "lucide-react";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { startOpdracht } from "@/lib/acties";
import type { AandachtGroep, Aandachtspunt, Ernst } from "@/lib/domein/aandacht";

const STIP: Record<Ernst, string> = { fout: "bg-fout", waarschuwing: "bg-let-op", info: "bg-info" };

/** Eén knop die een bot-taak klaarzet (WOM-sync, rank-check, testbericht). */
export function TaakKnop({ taak, label, variant = "secundair", uit }: {
  taak: string; label: string; variant?: "primair" | "secundair"; uit?: boolean;
}) {
  return (
    <ActieFormulier actie={startOpdracht} className="contents">
      <input type="hidden" name="soort" value={taak} />
      <Knop variant={variant} uit={uit}>{label}</Knop>
    </ActieFormulier>
  );
}

const GROEP_TITEL: Record<AandachtGroep, string> = { taak: "Te doen", bot: "Bot en instellingen" };

function Punten({ punten, botOnline }: { punten: Aandachtspunt[]; botOnline: boolean }) {
  return (
    <ul className="divide-y divide-paneel-rand/60">
      {punten.map((p) => (
        <li key={p.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 gap-3">
            <span aria-hidden className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${STIP[p.ernst]}`} />
            <div className="min-w-0">
              <div className="font-medium text-tekst">{p.titel}</div>
              {p.uitleg && <div className="mt-0.5 text-sm text-tekst-2">{p.uitleg}</div>}
            </div>
          </div>
          {p.actie && (
            <div className="shrink-0 pl-5 sm:pl-0">
              {p.actie.soort === "link" ? (
                <Link href={p.actie.href} className="knop-secundair">
                  {p.actie.label}
                </Link>
              ) : (
                <TaakKnop taak={p.actie.taak} label={p.actie.label} variant="primair" uit={!botOnline} />
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Twee blokken: wat staff moet doen, en wat de bot of een instelling nodig heeft. Een storing gaat voor. */
export function AandachtLijst({ punten, botOnline }: { punten: Aandachtspunt[]; botOnline: boolean }) {
  if (!punten.length) {
    return (
      <p className="flex items-center gap-2 text-sm text-goed">
        <CheckCircle2 aria-hidden className="size-4" /> Alles loopt. Er is nu niets dat je aandacht nodig heeft.
      </p>
    );
  }
  const taken = punten.filter((p) => p.groep === "taak");
  const bot = punten.filter((p) => p.groep === "bot");
  if (!taken.length || !bot.length) return <Punten punten={punten} botOnline={botOnline} />;
  const storing = bot.some((p) => p.ernst === "fout");
  const blokken: [AandachtGroep, Aandachtspunt[]][] = storing ? [["bot", bot], ["taak", taken]] : [["taak", taken], ["bot", bot]];
  return (
    <div className="space-y-5">
      {blokken.map(([groep, lijst]) => (
        <section key={groep} aria-label={GROEP_TITEL[groep]}>
          <h3 className="mb-2 text-hulp font-medium uppercase tracking-wide text-tekst-3">
            {GROEP_TITEL[groep]} ({lijst.length})
          </h3>
          <Punten punten={lijst} botOnline={botOnline} />
        </section>
      ))}
    </div>
  );
}
