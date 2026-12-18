import { CheckCircle2 } from "lucide-react";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { startOpdracht } from "@/lib/acties";
import type { Aandachtspunt, Ernst } from "@/lib/domein/aandacht";

const STIP: Record<Ernst, string> = { fout: "bg-rose-500", waarschuwing: "bg-orange-400", info: "bg-sky-400" };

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

export function AandachtLijst({ punten, botOnline }: { punten: Aandachtspunt[]; botOnline: boolean }) {
  if (!punten.length) {
    return (
      <p className="flex items-center gap-2 text-sm text-emerald-300">
        <CheckCircle2 aria-hidden className="size-4" /> Alles loopt. Er is nu niets dat je aandacht nodig heeft.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-paneel-rand/60">
      {punten.map((p) => (
        <li key={p.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 gap-3">
            <span aria-hidden className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${STIP[p.ernst]}`} />
            <div className="min-w-0">
              <div className="font-medium text-white">{p.titel}</div>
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
