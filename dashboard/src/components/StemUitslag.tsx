import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Emoji } from "@/components/DiscordTekst";
import { telStemmen, zetUitslag } from "@/lib/acties-berichten";
import { BOSSES, SKILLS } from "@/lib/domein/osrs";
import { eventSoort } from "@/lib/domein/stemevent";
import { uitslag, type VerzondenBericht } from "@/lib/domein/templates";
import { utcNaarLokaalVeld } from "@/lib/domein/tijd";

// Stemmen en uitslag van een geplaatst stembericht: onder Events > Stemmen en Berichten > Geplaatst.

export function Stemmen({ bericht }: { bericht: VerzondenBericht }) {
  const u = uitslag(bericht);
  if (!u) return <span className="text-tekst-3">nog niet geteld</span>;
  const top = [...u.rijen].sort((a, b) => b.stemmen - a.stemmen).slice(0, 3);
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {top.map((r) => (
        <span key={r.emoji} className={`inline-flex items-center gap-1 ${r.stemmen === u.max && u.max > 0 ? "font-semibold text-white" : "text-tekst"}`}>
          <Emoji tekst={r.emoji} /> {r.stemmen}
        </span>
      ))}
      <span className="text-hulp text-tekst-3">{u.totaal} totaal</span>
    </span>
  );
}

/** Winnaar van een geteld stemevent, met een link om hem als event te plannen als WOM hem bijhoudt. */
export function Winnaar({ bericht }: { bericht: VerzondenBericht }) {
  const u = uitslag(bericht);
  if (!u || !u.max || !bericht.opties?.length) return null;
  const winnaars = bericht.opties.filter((o) => (bericht.stemmen?.[o.emoji] ?? 0) === u.max);
  const w = winnaars.length === 1 ? winnaars[0] : null;
  const soort = eventSoort(w?.metric, BOSSES, SKILLS);
  const plan = w && soort ? new URLSearchParams({
    tab: "planning", nieuw: "1", soort, metric: w.metric!, titel: w.naam,
    ...(bericht.event_start && new Date(bericht.event_start) > new Date() ? { start: utcNaarLokaalVeld(bericht.event_start) } : {}),
  }) : null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
      <span className="text-tekst-2">
        {w ? <>Winnaar: <Emoji tekst={w.emoji} /> {w.naam}</> : `Gelijkspel: ${winnaars.map((o) => o.naam).join(", ")}`}
      </span>
      {plan && <Link href={`/events?${plan}`} className="text-goud-licht hover:underline">Plan als {soort}-event</Link>}
    </div>
  );
}

/** Knoppen onder een geplaatst stembericht: stemmen tellen en de uitslag eronder zetten. */
export function StemKnoppen({ bericht: b }: { bericht: VerzondenBericht }) {
  if (!b.message_id || !b.reacties.length) return null;
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <ActieFormulier actie={telStemmen}>
        <input type="hidden" name="id" value={b.id} />
        <Knop variant="secundair" klein>Stemmen tellen</Knop>
      </ActieFormulier>
      {b.opties?.length ? (
        <ActieFormulier actie={zetUitslag}>
          <input type="hidden" name="id" value={b.id} />
          <Knop variant="secundair" klein bevestig={{
            vraag: "Uitslag onder het stembericht zetten?",
            uitleg: "De bot telt de stemmen en bewerkt het stembericht in Discord: de winnaar komt eronder. Er komt geen nieuw bericht bij. Opnieuw doen vervangt de vorige uitslag.",
            ja: "Uitslag plaatsen", nee: "Nog niet",
          }}>{b.uitslag_op ? "Uitslag bijwerken" : "Uitslag plaatsen"}</Knop>
        </ActieFormulier>
      ) : null}
    </div>
  );
}
