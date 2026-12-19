"use client";

import { Loader2, RefreshCw, Scale, Search, UserPlus, X } from "lucide-react";
import { useId, useMemo, useState, useTransition } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, type BadgeSoort } from "@/components/ui";
import { slaTeamIndelingOp } from "@/lib/acties-bingo";
import { haalWomWaarden } from "@/lib/acties-wom";
import {
  NIVEAUS, geefNiveaus, kandidaten as maakKandidaten, leesNamenlijst, samenvatting, verdeel, zoekLeden,
  type Kandidaat, type LidStats, type Niveau, type WomWaarden,
} from "@/lib/domein/teamindeling";

const KLEUR: Record<Niveau, BadgeSoort> = { endgame: "goud", midgame: "info", beginner: "neutraal" };
const LABEL = Object.fromEntries(NIVEAUS.map((n) => [n.niveau, n.label])) as Record<Niveau, string>;
const POOL = "";

function NiveauBadge({ niveau }: { niveau: Niveau }) {
  return <Badge soort={KLEUR[niveau]}>{LABEL[niveau]}</Badge>;
}

/**
 * Teamleden kiezen in het dashboard: zoek leden of plak een inschrijflijst, en verdeel ze
 * eerlijk over de teams (zelfde aantal beginners, midgamers en endgamers per team).
 * Pas na "Indeling opslaan" gaat het naar de database; de bot leest de teams daarna zelf.
 */
export function TeamIndeler({ bingoId, teams, rijen, wom, kaartBosses, bossOpties, bewerkbaar }: {
  bingoId: string; teams: { id: string; naam: string; leden: string[] }[]; rijen: LidStats[]; wom: WomWaarden;
  /** bosses die op deze kaart lijken te staan (uit de tegels en droptabellen) */
  kaartBosses: string[]; bossOpties: { sleutel: string; label: string }[]; bewerkbaar: boolean;
}) {
  const id = useId();
  const [bosses, setBosses] = useState(kaartBosses);
  const [waarden, setWaarden] = useState(wom);
  const [laden, start] = useTransition();
  const kandidaten = useMemo(() => maakKandidaten(rijen, waarden, bosses), [rijen, waarden, bosses]);
  const label = (b: string) => bossOpties.find((o) => o.sleutel === b)?.label ?? b;
  const zonderKc = bosses.filter((b) => !waarden[b]);
  const perId = useMemo(() => {
    const m = new Map(kandidaten.map((k) => [k.discord_id, k]));
    // Leden die via /bingo team zijn toegevoegd maar niet (meer) actief in de clan staan.
    for (const t of teams) for (const d of t.leden) if (!m.has(d)) {
      m.set(d, { discord_id: d, naam: `Onbekend lid (…${d.slice(-4)})`, discord_name: null, wom_player_id: null,
        combat: 0, totaal: 0, ehb: 0, ehp: null, kc: {}, score: 0, niveau: "beginner" });
    }
    return m;
  }, [kandidaten, teams]);

  const [plek, setPlek] = useState<Record<string, string>>(() =>
    Object.fromEntries(teams.flatMap((t) => t.leden.map((d) => [d, t.id]))));
  const [gewijzigd, setGewijzigd] = useState(false);
  const [zoek, setZoek] = useState("");
  const [plakken, setPlakken] = useState(false);
  const [lijst, setLijst] = useState("");
  const [melding, setMelding] = useState<string | null>(null);

  const wijzig = (nieuw: Record<string, string>) => { setPlek(nieuw); setGewijzigd(true); };
  // Niveau binnen de deelnemers (sterkste 30% endgame …); bij heel weinig deelnemers binnen de clan.
  const deelnemersNiveau = useMemo(() => {
    const alle = Object.keys(plek).map((d) => perId.get(d)!).filter(Boolean);
    return new Map((alle.length >= 6 ? geefNiveaus(alle) : alle).map((k) => [k.discord_id, k]));
  }, [plek, perId]);
  const leden = (teamId: string) => Object.entries(plek).filter(([, t]) => t === teamId)
    .map(([d]) => deelnemersNiveau.get(d)!).filter(Boolean).sort((a, b) => b.score - a.score);
  const treffers = zoekLeden(kandidaten.filter((k) => !(k.discord_id in plek)), zoek);
  const deelnemers = Object.keys(plek).length;

  const voegToe = (ks: Kandidaat[]) => wijzig({ ...plek, ...Object.fromEntries(ks.filter((k) => !(k.discord_id in plek)).map((k) => [k.discord_id, POOL])) });
  const haalWeg = (d: string) => { const { [d]: _, ...rest } = plek; void _; wijzig(rest); };

  const verdeelEerlijk = () => {
    const alle = [...deelnemersNiveau.values()];
    const indeling = verdeel(alle, teams.length);
    wijzig(Object.fromEntries(indeling.flatMap((t, i) => t.map((k) => [k.discord_id, teams[i].id]))));
    setMelding(`${alle.length} deelnemers verdeeld over ${teams.length} teams. Controleer het en druk op Indeling opslaan.`);
  };

  const indeling = Object.fromEntries(teams.map((t) => [t.id, leden(t.id).map((k) => k.discord_id)]));
  const kolommen = [...teams.map((t) => ({ id: t.id, naam: t.naam })), { id: POOL, naam: "Nog niet ingedeeld" }];

  if (!kandidaten.length && !deelnemers) {
    return <p className="text-sm text-tekst-3">Geen leden met een gekoppeld Discord-account gevonden. Na de volgende sync verschijnen ze hier.</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg bg-black/20 p-3 text-sm">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="text-tekst-2">Bosses van deze kaart:</span>
          {bosses.length ? bosses.map((b) => (
            <span key={b} className="flex items-center gap-1 rounded-full border border-paneel-rand bg-paneel-hoog py-0.5 pl-2 pr-1 text-xs">
              {label(b)}{!waarden[b] && <span className="text-let-op">(nog geen KC)</span>}
              {bewerkbaar && (
                <button type="button" onClick={() => setBosses(bosses.filter((x) => x !== b))} aria-label={`${label(b)} weghalen`}
                  className="rounded-full p-0.5 text-tekst-3 hover:text-white"><X aria-hidden className="size-3" /></button>
              )}
            </span>
          )) : <span className="text-tekst-3">geen gevonden</span>}
          {bewerkbaar && bosses.length < 12 && (
            <select aria-label="Boss toevoegen" value="" className="veld w-auto py-0.5 text-xs"
              onChange={(e) => e.target.value && setBosses([...bosses, e.target.value])}>
              <option value="">+ boss</option>
              {bossOpties.filter((o) => !bosses.includes(o.sleutel)).map((o) => <option key={o.sleutel} value={o.sleutel}>{o.label}</option>)}
            </select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="knop-secundair knop-klein" disabled={laden} onClick={() => start(async () => {
            const res = await haalWomWaarden(bosses);
            setWaarden((w) => ({ ...w, ...res.waarden }));
            setMelding(res.fout ?? `Wise Old Man bijgewerkt${res.opgehaald ? ` (${res.opgehaald} ranglijsten opgehaald)` : " (was nog actueel)"}.`);
          })}>
            {laden ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <RefreshCw aria-hidden className="size-4" />}
            KC, EHB en EHP ophalen
          </button>
          <span className="text-hulp text-tekst-3">
            {zonderKc.length ? `Haal eerst de KC op voor ${zonderKc.map(label).join(", ")}; die tellen nu nog niet mee.` : "Weging: kaart-KC 30%, EHB 25%, combat, totaal level en EHP elk 15%."}
          </span>
        </div>
      </div>

      {bewerkbaar && (
        <div className="flex flex-col gap-2">
          <div className="relative">
            <label htmlFor={`${id}-zoek`} className="sr-only">Lid zoeken</label>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-tekst-3" />
            <input id={`${id}-zoek`} type="search" value={zoek} onChange={(e) => setZoek(e.target.value)} autoComplete="off"
              placeholder="Zoek een lid op RSN of Discord-naam" className="veld pl-9"
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (treffers[0]) { voegToe([treffers[0]]); setZoek(""); } } }} />
            {treffers.length > 0 && (
              <ul role="listbox" aria-label="Gevonden leden" className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-paneel-rand bg-paneel-hoog py-1 shadow-xl">
                {treffers.map((k) => (
                  <li key={k.discord_id} role="option" aria-selected={false}
                    onMouseDown={(e) => { e.preventDefault(); voegToe([k]); setZoek(""); }}
                    className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm text-tekst hover:bg-white/5 hover:text-white">
                    <UserPlus aria-hidden className="size-4 text-tekst-3" />
                    <span className="flex-1">{k.naam}{k.discord_name && k.discord_name !== k.naam && <span className="text-tekst-3"> · {k.discord_name}</span>}</span>
                    <NiveauBadge niveau={k.niveau} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="knop-ghost" onClick={() => setPlakken((p) => !p)}>Inschrijflijst plakken</button>
            <button type="button" className="knop-secundair" disabled={teams.length < 2 || !deelnemers} onClick={verdeelEerlijk}
              title={teams.length < 2 ? "Maak eerst minstens twee teams" : undefined}>
              <Scale aria-hidden className="size-4" />Eerlijk verdelen
            </button>
            {deelnemers > 0 && (
              <button type="button" className="knop-ghost" onClick={() => { wijzig({}); setMelding(null); }}>Iedereen weghalen</button>
            )}
          </div>
          {plakken && (
            <div className="rounded-lg border border-paneel-rand p-3">
              <label htmlFor={`${id}-lijst`} className="label">Namen, één per regel of met komma&apos;s (RSN of Discord-naam)</label>
              <textarea id={`${id}-lijst`} rows={5} value={lijst} onChange={(e) => setLijst(e.target.value)} className="veld text-sm" />
              <button type="button" className="knop-secundair mt-2" disabled={!lijst.trim()} onClick={() => {
                const { gevonden, onbekend } = leesNamenlijst(kandidaten, lijst);
                voegToe(gevonden);
                setMelding(`${gevonden.length} ${gevonden.length === 1 ? "lid" : "leden"} toegevoegd.${onbekend.length ? ` Niet gevonden: ${onbekend.join(", ")}.` : ""}`);
                setLijst(""); setPlakken(false);
              }}>Toevoegen</button>
            </div>
          )}
          {teams.length < 2 && <p className="text-hulp text-tekst-3">Voor eerlijk verdelen heb je minstens twee teams nodig.</p>}
        </div>
      )}

      {melding && <p role="status" className="text-hulp text-tekst-2">{melding}</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        {kolommen.map((kolom) => {
          const lijstLeden = leden(kolom.id);
          if (kolom.id === POOL && !lijstLeden.length) return null;
          const s = samenvatting(lijstLeden);
          return (
            <section key={kolom.id || "pool"} aria-label={kolom.naam}
              className={`rounded-lg border p-3 ${kolom.id === POOL ? "border-dashed border-let-op/40" : "border-paneel-rand"}`}>
              <header className="mb-2">
                <h3 className="font-medium text-white">{kolom.naam} <span className="text-tekst-3">({s.aantal})</span></h3>
                {s.aantal > 0 && (
                  <p className="text-hulp text-tekst-3">
                    {s.per.endgame} endgame · {s.per.midgame} midgame · {s.per.beginner} beginner · gem. sterkte {s.gemiddeld}
                  </p>
                )}
              </header>
              {lijstLeden.length ? (
                <ul className="flex flex-col gap-1">
                  {lijstLeden.map((k) => (
                    <li key={k.discord_id} className="flex items-center gap-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-tekst">{k.naam}</div>
                        {k.combat > 0 && (
                          <div className="text-hulp text-tekst-3">
                            cb {k.combat} · {k.totaal} total · {k.ehb} EHB{k.ehp !== null ? ` · ${k.ehp} EHP` : ""}
                            {bosses.some((b) => k.kc[b]) ? ` · ${bosses.reduce((s2, b) => s2 + (k.kc[b] ?? 0), 0)} KC op de kaart` : ""}
                          </div>
                        )}
                      </div>
                      <NiveauBadge niveau={k.niveau} />
                      {bewerkbaar && (
                        <>
                          <label className="sr-only" htmlFor={`${id}-${k.discord_id}`}>Team van {k.naam}</label>
                          <select id={`${id}-${k.discord_id}`} value={plek[k.discord_id]} className="veld w-28 py-1 text-xs"
                            onChange={(e) => wijzig({ ...plek, [k.discord_id]: e.target.value })}>
                            {kolommen.map((t) => <option key={t.id || "pool"} value={t.id}>{t.id === POOL ? "Geen team" : t.naam}</option>)}
                          </select>
                          <button type="button" onClick={() => haalWeg(k.discord_id)} aria-label={`${k.naam} weghalen`}
                            className="rounded p-1 text-tekst-3 hover:bg-white/5 hover:text-white">
                            <X aria-hidden className="size-4" />
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-hulp text-tekst-3">Nog niemand.</p>}
            </section>
          );
        })}
      </div>

      {bewerkbaar && (
        <ActieFormulier actie={slaTeamIndelingOp} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="bingo_id" value={bingoId} />
          <input type="hidden" name="indeling" value={JSON.stringify(indeling)} />
          <Knop>Indeling opslaan</Knop>
          {gewijzigd && <span className="text-hulp text-let-op">Nog niet opgeslagen</span>}
          {leden(POOL).length > 0 && <span className="text-hulp text-tekst-3">{leden(POOL).length} nog zonder team; die tellen niet mee.</span>}
        </ActieFormulier>
      )}
    </div>
  );
}
