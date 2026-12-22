import { Check } from "lucide-react";

import type { BotStap } from "@/lib/domein/tijdlijn";

/** Wat de bot voor dit event in Discord zet, en wat al gebeurd is. */
export function BotTijdlijn({ stappen }: { stappen: BotStap[] }) {
  return (
    <ol className="space-y-4">
      {stappen.map((s) => (
        <li key={s.titel} className="flex gap-3">
          <span aria-hidden className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 ${
            s.klaar ? "border-goed bg-goed text-white" : s.bezig ? "border-goud" : "border-paneel-rand"}`}>
            {s.klaar && <Check className="size-3.5" />}
          </span>
          <span className="min-w-0 text-sm">
            <span className={`block font-semibold ${s.klaar || s.bezig ? "text-tekst" : "text-tekst-2"}`}>
              {s.titel}<span className="sr-only">{s.klaar ? " (gedaan)" : s.bezig ? " (nu bezig)" : " (nog niet)"}</span>
            </span>
            <span className="block text-tekst-3">{s.wanneer}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
