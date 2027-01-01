"use client";

import { ArrowRight, Loader2, RefreshCw, Scale, Search, Trash2, UserPlus, Users, X } from "lucide-react";
import { useId, useMemo, useRef, useState, useTransition } from "react";

import { ActieFormulier, Knop, useWegWaarschuwing } from "@/components/ActieFormulier";
import { Keuzelijst } from "@/components/Keuzelijst";
import { NiveauBadge } from "@/components/Niveau";
import { Kaart } from "@/components/ui";
import { slaTeamsOp } from "@/lib/acties-bingo";
import { haalWomWaarden } from "@/lib/acties-wom";
import {
  MAX_TEAMS, TEAMNAAM_MAX, kandidaten as maakKandidaten, leesNamenlijst, samenvatting, teamsAfdruk, verdeel, zetAantalTeams, zoekLeden,
  type Kandidaat, type LidStats, type TeamConcept, type WomWaarden,
} from "@/lib/domein/teamindeling";

const POOL = "";

/**
 * Stap Teams: wie doen er mee, in hoeveel teams, en wie zit waar. De knop maakt de teams met een naam
 * en verdeelt de deelnemers eerlijk (zelfde aantal beginners, midgamers en endgamers per team).
 * Pas na opslaan gaat het naar de database; de bot leest de teams daarna zelf.
 */
export function TeamIndeler({ bingoId, teams: opgeslagen, rijen, wom, kaartBosses, bossOpties, rollen, bewerkbaar, concept }: {
  bingoId: string;
  /** vast = heeft al Discord-kanalen of afgevinkte vakjes, kan dus niet weg */
  teams: { id: string; naam: string; rol_id: string | null; leden: string[]; vast: boolean }[];
  rijen: LidStats[]; wom: WomWaarden;
  /** bosses die op deze kaart lijken te staan (uit de tegels en droptabellen) */
  kaartBosses: string[]; bossOpties: { sleutel: string; label: string }[];
  rollen: { id: string; naam: string }[]; bewerkbaar: boolean; concept: boolean;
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
    for (const t of opgeslagen) for (const d of t.leden) if (!m.has(d)) {
      m.set(d, { member_id: d, discord_id: d, naam: `Onbekend lid (…${d.slice(-4)})`, discord_name: null, wom_player_id: null,
        combat: 0, totaal: 0, ehb: 0, ehp: null, kc: {}, raids: null, score: 0,
        berekend: "beginner", reden: "niet in de ledenlijst", eigen: null, niveau: "beginner" });
    }
    return m;
  }, [kandidaten, opgeslagen]);

  const nummer = useRef(0);
  const [teams, setTeams] = useState<TeamConcept[]>(() => opgeslagen.map((t) => ({
    sleutel: t.id, id: t.id, naam: t.naam, rol_id: t.rol_id, vast: t.vast })));
  const [aantal, setAantal] = useState(Math.max(2, opgeslagen.length));

  const [plek, setPlek] = useState<Record<string, string>>(() =>
    Object.fromEntries(opgeslagen.flatMap((t) => t.leden.map((d) => [d, t.id]))));
  const [gewijzigd, setGewijzigd] = useState(false);
  useWegWaarschuwing(gewijzigd);
  const [zoek, setZoek] = useState("");
  const [plakken, setPlakken] = useState(false);
  const [lijst, setLijst] = useState("");
  const [melding, setMelding] = useState<string | null>(null);

  const wijzig = (nieuw: Record<string, string>) => { setPlek(nieuw); setGewijzigd(true); };
  const leden = (teamId: string) => Object.entries(plek).filter(([, t]) => t === teamId)
    .map(([d]) => perId.get(d)!).filter(Boolean).sort((a, b) => b.score - a.score);
  const treffers = zoekLeden(kandidaten.filter((k) => !(k.discord_id in plek)), zoek);
  const deelnemers = Object.keys(plek).length;

  const voegToe = (ks: Kandidaat[]) => wijzig({ ...plek, ...Object.fromEntries(ks.filter((k) => !(k.discord_id in plek)).map((k) => [k.discord_id, POOL])) });
  const haalWeg = (d: string) => { const { [d]: _, ...rest } = plek; void _; wijzig(rest); };

  const verdeelEerlijk = () => {
    const nieuw = zetAantalTeams(teams, aantal, () => `nieuw-${++nummer.current}`);
    const alle = Object.keys(plek).map((d) => perId.get(d)!).filter(Boolean);
    setTeams(nieuw);
    setAantal(nieuw.length);
    wijzig(Object.fromEntries(verdeel(alle, nieuw.length).flatMap((t, i) => t.map((k) => [k.discord_id, nieuw[i].sleutel]))));
    setMelding(`${alle.length ? `${alle.length} deelnemers verdeeld over ${nieuw.length} teams` : `${nieuw.length} teams zonder leden`}. Controleer het hieronder en sla op.${
      nieuw.length > aantal ? " Teams met Discord-kanalen of afgevinkte vakjes blijven bestaan." : ""}`);
  };
  const pasTeamAan = (sleutel: string, velden: Partial<TeamConcept>) => {
    setTeams(teams.map((t) => (t.sleutel === sleutel ? { ...t, ...velden } : t)));
    setGewijzigd(true);
  };
  const haalTeamWeg = (sleutel: string) => {
    setTeams(teams.filter((t) => t.sleutel !== sleutel));
    wijzig(Object.fromEntries(Object.entries(plek).map(([d, t]) => [d, t === sleutel ? POOL : t])));
  };

  const invoer = teams.map((t) => ({ id: t.id, naam: t.naam, rol_id: t.rol_id, leden: leden(t.sleutel).map((k) => k.discord_id) }));
  const kolommen = [...teams.map((t) => ({ id: t.sleutel, naam: t.naam || "Zonder naam" })), { id: POOL, naam: "Nog niet ingedeeld" }];

  return (
    <div className="flex flex-col gap-6">
      {bewerkbaar && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Kaart titel={`Wie doen er mee? (${deelnemers})`}
            uitleg="Zoek leden of plak de inschrijflijst. Alleen leden met een gekoppeld Discord-account staan erin.">
            <div className="flex flex-col gap-3">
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
                    className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm text-tekst hover:bg-tekst/5 hover:text-tekst">
                    <UserPlus aria-hidden className="size-4 text-tekst-3" />
                    <span className="flex-1">{k.naam}{k.discord_name && k.discord_name !== k.naam && <span className="text-tekst-3"> · {k.discord_name}</span>}</span>
                    <NiveauBadge niveau={k.niveau} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="knop-secundair" onClick={() => setPlakken((p) => !p)} aria-expanded={plakken}>Inschrijflijst plakken</button>
            {deelnemers < kandidaten.length && (
              <button type="button" className="knop-ghost" onClick={() => voegToe(kandidaten)}>
                <Users aria-hidden className="size-4" />Alle {kandidaten.length} leden
              </button>
            )}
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
            </div>
          </Kaart>

          <Kaart titel="Hoeveel teams?"
            uitleg="De bot geeft elk team een naam en evenveel beginners, midgamers en endgamers. Namen en leden kun je daarna aanpassen.">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="label" htmlFor={`${id}-aantal`}>Aantal teams</label>
                <Keuzelijst id={`${id}-aantal`} value={aantal} onChange={(e) => setAantal(Number(e.target.value))} className="veld w-24">
                  {Array.from({ length: MAX_TEAMS - 1 }, (_, i) => i + 2).map((n) => <option key={n} value={n}>{n}</option>)}
                </Keuzelijst>
              </div>
              <button type="button" className="knop-primair" onClick={verdeelEerlijk}>
                <Scale aria-hidden className="size-4" />{!deelnemers ? "Teams maken" : teams.length > 1 ? "Opnieuw eerlijk verdelen" : "Teams maken en verdelen"}
              </button>
            </div>
            {!deelnemers && <p className="mt-3 text-hulp text-tekst-3">Nog geen deelnemers? Dan maak je lege teams, bijvoorbeeld om per team een Discord-rol te koppelen. Met één leeg team speelt de hele clan samen.</p>}
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-tekst-2 hover:text-tekst">
                Waar let de verdeling op?{zonderKc.length ? <span className="text-let-op"> KC nog ophalen</span> : null}
              </summary>
      <div className="mt-3">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="text-tekst-2">Bosses van deze kaart:</span>
          {bosses.length ? bosses.map((b) => (
            <span key={b} className="flex items-center gap-1 rounded-full border border-paneel-rand bg-paneel-hoog py-0.5 pl-2 pr-1 text-xs">
              {label(b)}{!waarden[b] && <span className="text-let-op">(nog geen KC)</span>}
              {bewerkbaar && (
                <button type="button" onClick={() => setBosses(bosses.filter((x) => x !== b))} aria-label={`${label(b)} weghalen`}
                  className="rounded-full p-0.5 text-tekst-3 hover:text-tekst"><X aria-hidden className="size-3" /></button>
              )}
            </span>
          )) : <span className="text-tekst-3">geen gevonden</span>}
          {bewerkbaar && bosses.length < 8 && (
            <Keuzelijst aria-label="Boss toevoegen" value="" className="veld w-auto py-0.5 text-xs"
              onChange={(e) => e.target.value && setBosses([...bosses, e.target.value])}>
              <option value="">+ boss</option>
              {bossOpties.filter((o) => !bosses.includes(o.sleutel)).map((o) => <option key={o.sleutel} value={o.sleutel}>{o.label}</option>)}
            </Keuzelijst>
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

            </details>
          </Kaart>
        </div>
      )}

      {melding && <p role="status" className="text-sm text-tekst">{melding}</p>}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {kolommen.map((kolom) => {
          const lijstLeden = leden(kolom.id);
          const team = teams.find((t) => t.sleutel === kolom.id);
          if (!team && !lijstLeden.length) return null;
          const s = samenvatting(lijstLeden);
          return (
            <section key={kolom.id || "pool"} aria-label={kolom.naam}
              className={`min-w-0 rounded-xl border bg-paneel p-4 ${team ? "border-paneel-rand" : "border-dashed border-let-op/40"}`}>
              <header className="mb-3">
                {team && bewerkbaar ? (
                  <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor={`${id}-naam-${kolom.id}`}>Teamnaam</label>
                    <input id={`${id}-naam-${kolom.id}`} value={team.naam} maxLength={TEAMNAAM_MAX} className="veld font-medium"
                      onChange={(e) => pasTeamAan(kolom.id, { naam: e.target.value })} />
                    {teams.length > 1 && !team.vast && (
                      <button type="button" onClick={() => haalTeamWeg(kolom.id)} aria-label={`Team ${kolom.naam} weghalen`}
                        className="rounded p-2 text-tekst-3 hover:bg-tekst/5 hover:text-tekst"><Trash2 aria-hidden className="size-4" /></button>
                    )}
                  </div>
                ) : <h3 className="font-medium text-tekst">{kolom.naam}</h3>}
                <p className="mt-1.5 text-hulp text-tekst-3">
                  {s.aantal === 1 ? "1 lid" : `${s.aantal} leden`}
                  {s.aantal > 0 && ` · ${s.per.endgame} endgame · ${s.per.midgame} midgame · ${s.per.beginner} beginner · gem. sterkte ${s.gemiddeld}`}
                </p>
              </header>
              {lijstLeden.length ? (
                <ul className="flex flex-col gap-1">
                  {lijstLeden.map((k) => (
                    <li key={k.discord_id} className="flex items-center gap-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-tekst">{k.naam}</div>
                        {k.combat > 0 && (
                          <div className="text-hulp text-tekst-3">
                            cb {k.combat} · {k.ehb} EHB
                            {bosses.some((b) => k.kc[b]) ? ` · ${bosses.reduce((s2, b) => s2 + (k.kc[b] ?? 0), 0)} KC op de kaart` : ""}
                          </div>
                        )}
                      </div>
                      <NiveauBadge niveau={k.niveau} eigen={!!k.eigen} />
                      {bewerkbaar && (
                        <>
                          <label className="sr-only" htmlFor={`${id}-${k.discord_id}`}>Team van {k.naam}</label>
                          <Keuzelijst id={`${id}-${k.discord_id}`} value={plek[k.discord_id]} className="veld w-28 py-1 text-xs"
                            onChange={(e) => wijzig({ ...plek, [k.discord_id]: e.target.value })}>
                            {kolommen.map((t) => <option key={t.id || "pool"} value={t.id}>{t.id === POOL ? "Geen team" : t.naam}</option>)}
                          </Keuzelijst>
                          <button type="button" onClick={() => haalWeg(k.discord_id)} aria-label={`${k.naam} weghalen`}
                            className="rounded p-1 text-tekst-3 hover:bg-tekst/5 hover:text-tekst">
                            <X aria-hidden className="size-4" />
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-hulp text-tekst-3">Nog niemand.</p>}
              {team && bewerkbaar && (
                <details className="mt-3 border-t border-paneel-rand pt-3 text-hulp" open={!!team.rol_id}>
                  <summary className="cursor-pointer text-tekst-3 hover:text-tekst">Discord-rol koppelen (optioneel)</summary>
                  <label className="sr-only" htmlFor={`${id}-rol-${kolom.id}`}>Discord-rol van {kolom.naam}</label>
                  {rollen.length ? (
                    <Keuzelijst id={`${id}-rol-${kolom.id}`} value={team.rol_id ?? ""} className="veld mt-2"
                      onChange={(e) => pasTeamAan(kolom.id, { rol_id: e.target.value || null })}>
                      <option value="">Geen rol</option>
                      {team.rol_id && !rollen.some((r) => r.id === team.rol_id) && <option value={team.rol_id}>Onbekende rol ({team.rol_id})</option>}
                      {rollen.map((r) => <option key={r.id} value={r.id}>@{r.naam}</option>)}
                    </Keuzelijst>
                  ) : (
                    <input id={`${id}-rol-${kolom.id}`} value={team.rol_id ?? ""} inputMode="numeric" placeholder="Rol-ID" className="veld mt-2 font-mono"
                      onChange={(e) => pasTeamAan(kolom.id, { rol_id: e.target.value.trim() || null })} />
                  )}
                  <p className="mt-1 text-tekst-3">Iedereen met deze rol hoort dan ook bij het team.</p>
                </details>
              )}
            </section>
          );
        })}
      </div>

      {bewerkbaar && (
        <ActieFormulier actie={slaTeamsOp} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="bingo_id" value={bingoId} />
          <input type="hidden" name="teams" value={JSON.stringify(invoer)} />
          <input type="hidden" name="teams_was" value={teamsAfdruk(opgeslagen)} />
          {concept
            ? <Knop naam="verder" waarde="kanalen">Opslaan en verder<ArrowRight aria-hidden className="size-4" /></Knop>
            : <Knop>Teams opslaan</Knop>}
          {gewijzigd && <span className="text-hulp text-let-op">Nog niet opgeslagen</span>}
          {leden(POOL).length > 0 && <span className="text-hulp text-tekst-3">{leden(POOL).length} nog zonder team; die tellen niet mee.</span>}
        </ActieFormulier>
      )}
    </div>
  );
}
