import { Fragment, type ReactNode } from "react";

import { emojiId } from "@/lib/domein/templates";

// Voorvertoning van een Discord-bericht: eigen emoji als plaatje, **vet**, regels behouden.
// Alles wordt als React-elementen opgebouwd, dus geen HTML-injectie.

const DELEN = /(<a?:[A-Za-z0-9_]{2,32}:\d{15,22}>|\*\*[^*\n]+\*\*)/g;

export function Emoji({ tekst, groot = false }: { tekst: string; groot?: boolean }) {
  const id = emojiId(tekst);
  const maat = groot ? "size-6" : "size-5";
  if (!id) return <span className={groot ? "text-xl leading-none" : undefined}>{tekst}</span>;
  const naam = /:([A-Za-z0-9_]+):/.exec(tekst)?.[1] ?? "emoji";
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Discord-CDN, kleine vaste plaatjes
    <img src={`https://cdn.discordapp.com/emojis/${id}.webp?size=48`} alt={`:${naam}:`} title={`:${naam}:`}
      className={`inline-block ${maat} align-text-bottom`} loading="lazy" />
  );
}

function regel(tekst: string): ReactNode[] {
  return tekst.split(DELEN).filter(Boolean).map((deel, i) => {
    if (deel.startsWith("<")) return <Emoji key={i} tekst={deel} />;
    if (deel.startsWith("**") && deel.endsWith("**")) return <strong key={i} className="font-semibold text-white">{deel.slice(2, -2)}</strong>;
    return <Fragment key={i}>{deel}</Fragment>;
  });
}

export function DiscordTekst({ tekst, reacties = [] }: { tekst: string; reacties?: string[] }) {
  return (
    <div className="rounded-lg bg-[#313338] p-4 text-[15px] leading-relaxed text-[#dbdee1]">
      {tekst.split("\n").map((r, i) => <div key={i} className="min-h-[1.4em] break-words">{regel(r)}</div>)}
      {reacties.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {reacties.map((r) => (
            <span key={r} className="inline-flex items-center gap-1 rounded-md border border-[#5865f2]/60 bg-[#5865f2]/15 px-1.5 py-0.5 text-sm">
              <Emoji tekst={r} /> 1
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
