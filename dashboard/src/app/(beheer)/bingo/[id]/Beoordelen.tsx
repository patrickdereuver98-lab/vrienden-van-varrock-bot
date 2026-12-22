import { ImageOff, Sparkles } from "lucide-react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Kaart, LegeStaat } from "@/components/ui";
import { beoordeel } from "@/lib/acties-bingo";
import { eisOmschrijving, itemsVan, type BingoTeam, type BingoVakje, type Inzending } from "@/lib/domein/bingo";
import { toonTijd } from "@/lib/domein/tijd";

function Screenshot({ url, klein = false }: { url?: string; klein?: boolean }) {
  if (!url) {
    return (
      <div className={`flex items-center justify-center rounded-lg border border-dashed border-paneel-rand text-tekst-3 ${klein ? "size-10" : "h-40 w-full"}`}>
        <ImageOff aria-hidden className="size-4" /><span className="sr-only">geen screenshot</span>
      </div>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="group block overflow-hidden rounded-lg border border-paneel-rand">
      {/* eslint-disable-next-line @next/next/no-img-element -- tijdelijke Supabase-link, geen optimalisatie nodig */}
      <img src={url} alt="Screenshot van de inzending" className={klein ? "size-10 object-cover" : "max-h-72 w-full object-contain bg-black/40 transition group-hover:opacity-90"} />
    </a>
  );
}

/** Voorselectie in "Tegel en item": wat de AI vond, of de hele tegel als die maar één item vraagt. */
function standaardKeuze(inz: Inzending, vakjes: BingoVakje[]): string {
  const vakje = vakjes.find((v) => v.id === inz.vakje_id);
  if (!vakje) return "";
  const eenvoudig = itemsVan(vakje).length === 1 && !eisOmschrijving(vakje);
  return `${vakje.id}::${eenvoudig ? "" : inz.item ?? ""}`;
}

function InzendingKaart({ inz, bingoId, vakjes, teams, url }: {
  inz: Inzending; bingoId: string; vakjes: BingoVakje[]; teams: BingoTeam[]; url?: string;
}) {
  const ai = inz.ai;
  return (
    <li className="grid gap-4 rounded-xl border border-paneel-rand bg-paneel-hoog p-4 md:grid-cols-[minmax(0,1fr)_18rem]">
      <Screenshot url={url} />
      <ActieFormulier actie={beoordeel} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={inz.id} />
        <input type="hidden" name="bingo_id" value={bingoId} />
        <div className="text-sm">
          <div className="font-medium text-tekst">{inz.naam ?? "Onbekend"}</div>
          <div className="text-hulp text-tekst-3">{toonTijd(inz.created_at, "kort")}</div>
        </div>
        <p className="flex gap-2 rounded-lg bg-paneel-hoog px-3 py-2 text-sm text-tekst-2">
          <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-goud-diep" />
          <span>
            {inz.reden}
            {ai?.uitleg && <span className="mt-1 block text-hulp text-tekst-3">AI: “{ai.uitleg}” ({Math.round(ai.zekerheid * 100)}% zeker)</span>}
          </span>
        </p>
        <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
          <div>
            <label className="label" htmlFor={`keuze-${inz.id}`}>Tegel en item</label>
            <select id={`keuze-${inz.id}`} name="keuze" className="veld"
              defaultValue={standaardKeuze(inz, vakjes)}>
              <option value="">Kies een tegel…</option>
              {vakjes.map((v) => {
                const items = itemsVan(v);
                if (items.length === 1 && !eisOmschrijving(v)) {
                  return <option key={v.id} value={`${v.id}::`}>{v.positie + 1}. {v.naam}</option>;
                }
                return (
                  <optgroup key={v.id} label={`${v.positie + 1}. ${v.naam}`}>
                    {items.map((i) => <option key={i.naam} value={`${v.id}::${i.naam}`}>{i.naam}</option>)}
                    <option value={`${v.id}::`}>Hele tegel in één keer af</option>
                  </optgroup>
                );
              })}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`aantal-${inz.id}`}>Aantal</label>
            <input id={`aantal-${inz.id}`} name="aantal" type="number" min={1} max={1000} defaultValue={inz.aantal ?? inz.ai?.aantal ?? 1} className="veld" />
          </div>
        </div>
        {teams.length > 1 && (
          <div>
            <label className="label" htmlFor={`team-${inz.id}`}>Team</label>
            <select id={`team-${inz.id}`} name="team_id" defaultValue={inz.team_id ?? ""} className="veld">
              {teams.map((t) => <option key={t.id} value={t.id}>{t.naam}</option>)}
            </select>
          </div>
        )}
        <input name="reden" maxLength={200} placeholder="Reden bij afkeuren (optioneel)" aria-label="Reden bij afkeuren" className="veld" />
        <input name="les" maxLength={500} placeholder="Les voor de AI (optioneel), bv. kleine wapen-iconen in de kist tellen ook"
          aria-label="Les voor de AI (optioneel)" className="veld" />
        <div className="flex flex-wrap gap-2">
          <Knop naam="besluit" waarde="goed">Goedkeuren</Knop>
          <Knop naam="besluit" waarde="fout" variant="secundair">Afkeuren</Knop>
        </div>
      </ActieFormulier>
    </li>
  );
}

/** Screenshots waar de AI over twijfelde; staff kiest de tegel en keurt goed of af. */
export function Beoordelen({ inzendingen, bingoId, vakjes, teams, screenshots }: {
  inzendingen: Inzending[]; bingoId: string; vakjes: BingoVakje[]; teams: BingoTeam[]; screenshots: Record<string, string>;
}) {
  if (!inzendingen.length) {
    return <LegeStaat>Niets te beoordelen. Twijfelt de AI over een screenshot, dan zie je die hier. Items die niet op de kaart staan, keurt de bot zelf af.</LegeStaat>;
  }
  return (
    <Kaart titel={`Te beoordelen (${inzendingen.length})`} uitleg="De AI twijfelde. Kies de juiste tegel en het item en keur goed, of keur af. De bot antwoordt onder de screenshot in Discord.">
      <ul className="grid gap-4">
        {inzendingen.map((i) => (
          <InzendingKaart key={i.id} inz={i} bingoId={bingoId} vakjes={vakjes} teams={teams} url={screenshots[i.id]} />
        ))}
      </ul>
    </Kaart>
  );
}
