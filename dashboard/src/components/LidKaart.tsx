import Link from "next/link";
import type { ReactNode } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Keuzelijst } from "@/components/Keuzelijst";
import { KopieerKnop } from "@/components/KopieerKnop";
import { KoppelVeld } from "@/components/Koppelen";
import { LidStaf } from "@/components/LidStaf";
import { LidStats } from "@/components/LidStats";
import { NIVEAU_LABEL, NiveauBadge } from "@/components/Niveau";
import { KoppelNurse, OntkoppelNurse } from "@/components/NurseKoppeling";
import { Badge, Plek } from "@/components/ui";
import { ontkoppelLid, werkLidBij } from "@/lib/acties";
import type { Lid, LidKaart as LidKaartData } from "@/lib/data";
import { metSoort } from "@/lib/domein/events";
import { alsFormulier } from "@/lib/domein/lidwijziging";
import { NURSE_RANK, type MainKoppelingen } from "@/lib/domein/nurses";
import { teHogeRank, volgendeRankup, type RankTier } from "@/lib/domein/ranks";
import type { Kandidaat } from "@/lib/domein/teamindeling";
import { dagenTussen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";

const STATUS: Record<string, { label: string; soort: "goed" | "neutraal" }> = {
  actief: { label: "actief", soort: "goed" },
  koppeling_nodig: { label: "geen Discord", soort: "neutraal" },
  verlaten: { label: "vertrokken", soort: "neutraal" },
};

const BRON: Record<string, string> = { auto: "automatisch", wom: "in-game (WOM)", import: "import" };
function bronTekst(bron: string): string {
  if (bron.startsWith("staff:dashboard:")) return `dashboard (${bron.slice(16)})`;
  if (bron.startsWith("staff:")) return "staff in Discord";
  return BRON[bron] ?? bron;
}

function Blok({ titel, children }: { titel: string; children: ReactNode }) {
  return (
    <section className="border-t border-paneel-rand pt-4">
      <h3 className="mb-3 text-sm font-semibold text-tekst">{titel}</h3>
      {children}
    </section>
  );
}

/** Hoe ver het lid is op weg naar de volgende rank. */
function Voortgang({ dagen, volgende, tiers, rank, vandaag }: {
  dagen: number; volgende: { rank: string; datum: string }; tiers: RankTier[]; rank: string | null; vandaag: string;
}) {
  const nodig = tiers.find((t) => t.name === volgende.rank)?.min_days;
  if (nodig == null) return null;
  const vanaf = Math.min(tiers.find((t) => t.name === rank)?.min_days ?? 0, nodig);
  const deel = nodig > vanaf ? Math.max(0, Math.min(1, (dagen - vanaf) / (nodig - vanaf))) : 1;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3 text-sm">
        <span className="font-semibold">Volgende rank: {volgende.rank}</span>
        {volgende.datum <= vandaag && <Badge soort="goud">nu geven</Badge>}
      </div>
      <div aria-hidden className="grid grid-cols-8 gap-1">
        {Array.from({ length: 8 }, (_, i) => <span key={i} className={`h-2 rounded-full ${i < Math.floor(deel * 8) ? "bg-goud" : "bg-paneel-rand"}`} />)}
      </div>
      <p className="mt-1.5 text-hulp text-tekst-3">{dagen} dagen, {nodig} nodig</p>
    </div>
  );
}

/** Alles over één lid op één plek: stats, rank en join-datum, Discord, geschiedenis en winsten. */
export function LidKaart({ kaart, tiers, niveau, xp30, leden, koppelingen, maatje, kaartHref, kanKoppelen }: {
  kaart: LidKaartData; tiers: RankTier[]; niveau: Kandidaat | null;
  /** Verdiende XP in de laatste 30 dagen (Wise Old Man), null = onbekend. */
  xp30: number | null;
  /** Alle leden en nurse → main, voor het blok over nurses (null = database nog niet bijgewerkt). */
  leden: Lid[]; koppelingen: MainKoppelingen | null;
  /** Wie dit lid op weg helpt (tabblad Nieuw). */
  maatje: string | null;
  /** Link naar een andere ledenkaart, met behoud van tab en filters. */
  kaartHref: (id: string) => string;
  /** De bot heeft de Discord-leden doorgegeven, dus staff kan hier iemand kiezen. */
  kanKoppelen: boolean;
}) {
  const { lid, ranks, namen, winsten, bingoTeam } = kaart;
  const rsn = lid.rsn ?? "Onbekend";
  const vandaag = vandaagLokaal();
  const dagen = lid.joined_clan_at ? dagenTussen(lid.joined_clan_at, vandaag) : null;
  const volgende = volgendeRankup(lid, tiers);
  const status = STATUS[lid.status];
  const teHoog = teHogeRank(lid, tiers, vandaag);
  const mainId = koppelingen?.get(lid.id);
  const main = mainId ? leden.find((l) => l.id === mainId) ?? null : null;
  const nurses = leden.filter((l) => koppelingen?.get(l.id) === lid.id);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-tekst-2">
        {status && <Badge soort={status.soort}>{status.label}</Badge>}
        {niveau && <NiveauBadge niveau={niveau.niveau} eigen={!!niveau.eigen} />}
        <span>{lid.current_rank ?? "geen rank"}{lid.manual_override ? " (vast)" : ""}</span>
        {dagen != null && <span>· {dagen} dagen in de clan</span>}
        {maatje && <span>· maatje: {maatje}</span>}
        {volgende && <span>· {volgende.rank} {volgende.datum <= vandaag ? "nu" : `op ${toonTijd(`${volgende.datum}T12:00:00Z`, "datum")}`}</span>}
      </div>
      {lid.rsn && (
        <div className="-mt-2 flex flex-wrap gap-2">
          <KopieerKnop waarde={lid.rsn} label="RSN kopiëren" />
          <a href={`https://wiseoldman.net/players/${encodeURIComponent(lid.rsn)}`} target="_blank" rel="noreferrer" className="knop-secundair knop-klein">
            Wise Old Man<span className="sr-only"> (opent in een nieuw tabblad)</span>
          </a>
        </div>
      )}
      {kaart.accounts.length > 1 && (
        <p className="-mt-3 text-hulp text-tekst-3">Accounts: {kaart.accounts.map((a) => a.rsn).join(", ")}</p>
      )}

      {volgende && !lid.manual_override && <Voortgang dagen={dagen ?? 0} volgende={volgende} tiers={tiers} rank={lid.current_rank} vandaag={vandaag} />}

      {teHoog && (
        <p className="rounded-lg border border-let-op/30 bg-let-op/[0.07] px-3 py-2 text-sm text-tekst">
          <strong className="text-let-op">Rank te hoog.</strong> {teHoog.dagen} van {teHoog.nodig} dagen, {lid.current_rank} mag vanaf{" "}
          {toonTijd(`${teHoog.datum}T12:00:00Z`, "datum")}.{lid.source === "wom" && " De join-datum is geschat: de dag dat de bot dit lid voor het eerst in Wise Old Man zag."}{" "}
          {teHoog.hoort ? `Bij de diensttijd hoort ${teHoog.hoort}.` : ""}
        </p>
      )}

      <Blok titel="Rank, join-datum en niveau">
        <ActieFormulier actie={werkLidBij} balk className="grid gap-3 sm:grid-cols-2 sm:items-end">
          <input type="hidden" name="id" value={lid.id} />
          <input type="hidden" name="rsn" value={rsn} />
          {/* Wat er nu staat; de actie schrijft alleen wat je hier anders zet. De velden hebben de waarde als
              `key`, zodat ze meeverversen als de database intussen veranderd is. */}
          {Object.entries(alsFormulier(lid)).map(([k, v]) => <input key={k} type="hidden" name={`${k}_was`} value={v} />)}
          <div>
            <label className="label" htmlFor="kaart-rank">Rank</label>
            <Keuzelijst key={lid.current_rank ?? ""} id="kaart-rank" name="current_rank" defaultValue={lid.current_rank ?? ""} className="veld">
              {!lid.current_rank && <option value="">Geen rank</option>}
              {/* Een rank die niet (meer) in de ladder staat, mag niet ongemerkt de eerste worden. */}
              {lid.current_rank && !tiers.some((t) => t.name === lid.current_rank) && <option>{lid.current_rank}</option>}
              {tiers.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
            </Keuzelijst>
          </div>
          <div>
            <label className="label" htmlFor="kaart-joined">Join-datum</label>
            <input key={lid.joined_clan_at ?? ""} id="kaart-joined" name="joined_clan_at" type="date" defaultValue={lid.joined_clan_at?.slice(0, 10) ?? ""} className="veld" />
          </div>
          <div>
            <label className="label" htmlFor="kaart-niveau">Niveau voor de bingo</label>
            <Keuzelijst key={lid.niveau_override ?? ""} id="kaart-niveau" name="niveau_override" defaultValue={lid.niveau_override ?? ""} className="veld">
              <option value="">Automatisch{niveau ? ` (${NIVEAU_LABEL[niveau.berekend]})` : ""}</option>
              <option value="beginner">Beginner</option>
              <option value="midgame">Midgame</option>
              <option value="endgame">Endgame</option>
            </Keuzelijst>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm text-tekst">
            <input key={String(lid.manual_override)} type="checkbox" name="manual_override" defaultChecked={lid.manual_override} className="accent-schild" />
            Rank vastzetten (bot past niets meer aan)
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm text-tekst sm:col-span-2">
            <input type="checkbox" name="rank_dm" defaultChecked className="accent-schild" />
            Bij een hogere rank: stuur het lid een DM
          </label>
        </ActieFormulier>
        <p className="mt-2 text-hulp text-tekst-3">
          {niveau ? `Niveau berekend: ${NIVEAU_LABEL[niveau.berekend]} (${niveau.reden}). ` : ""}
          Een nieuwe rank komt in de rankgeschiedenis en de bot zet de Discord-rol binnen een minuut om. Ken hem ook in-game toe.
        </p>
      </Blok>

      <LidStaf id={lid.id} rsn={rsn} notitie={lid.notes} kanDm={!!lid.discord_id && lid.status !== "verlaten"} />

      <LidStats rsn={rsn} xp30={xp30} bekend={niveau ? { combat: niveau.combat, totaal: niveau.totaal, ehb: niveau.ehb, ehp: niveau.ehp, raids: niveau.raids } : null} />


      {koppelingen && (lid.current_rank === NURSE_RANK || main) && (
        <Blok titel="Main-account">
          <p className="mb-3 text-sm text-tekst-2">
            {main ? <>Nurse van <Link href={kaartHref(main.id)} scroll={false} className="text-merk underline">{main.rsn ?? "?"}</Link>
              {main.status === "verlaten" ? " (vertrokken)" : main.current_rank ? ` (${main.current_rank})` : ""}.</>
              : "Een nurse is een alt. Bij welke main hoort dit account?"}
          </p>
          <div className="flex flex-wrap items-start gap-3">
            {lid.current_rank === NURSE_RANK && <KoppelNurse nurse={{ id: lid.id, rsn }} main={main?.rsn} />}
            {main && <OntkoppelNurse nurse={{ id: lid.id, rsn }} main={main.rsn ?? ""} />}
          </div>
        </Blok>
      )}
      {nurses.length > 0 && (
        <Blok titel={nurses.length === 1 ? "Nurse van dit lid" : "Nurses van dit lid"}>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {nurses.map((n) => (
              <li key={n.id}>
                <Link href={kaartHref(n.id)} scroll={false} className="text-merk underline">{n.rsn ?? "?"}</Link>
                {n.status === "verlaten" && <span className="text-tekst-3"> (vertrokken)</span>}
              </li>
            ))}
          </ul>
        </Blok>
      )}

      <Blok titel="Discord">
        {lid.discord_id ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <div className="text-tekst">{lid.discord_name ?? "Gekoppeld"}</div>
              <div className="font-mono text-hulp text-tekst-3">{lid.discord_id}</div>
            </div>
            <ActieFormulier actie={ontkoppelLid}>
              <input type="hidden" name="id" value={lid.id} />
              <input type="hidden" name="rsn" value={rsn} />
              <Knop variant="gevaar" klein bevestig={{
                vraag: `${rsn} ontkoppelen van Discord?`,
                uitleg: "De bot haalt de rank-rol in Discord eraf tot het lid zich opnieuw koppelt met /koppel. Een staffrol haal je zelf weg. De rank in het dashboard blijft staan.",
                ja: "Ontkoppelen", nee: "Laten staan",
              }}>Ontkoppelen</Knop>
            </ActieFormulier>
          </div>
        ) : kanKoppelen && lid.status !== "verlaten" && lid.rsn ? (
          <>
            <p className="mb-3 text-sm text-tekst-2">Niet gekoppeld. Wie in Discord is dit?</p>
            <KoppelVeld rsn={lid.rsn} />
          </>
        ) : (
          <p className="text-sm text-tekst-2">Niet gekoppeld. Het lid koppelt zich met <code>/koppel</code>, of staff met <code>/koppellid</code>.</p>
        )}
        {bingoTeam && (
          <p className="mt-3 text-sm text-tekst-2">
            Bingo: team <strong className="text-tekst">{bingoTeam.team}</strong> in{" "}
            <Link href={`/bingo/${bingoTeam.bingo_id}`} className="text-merk underline">{bingoTeam.bingo}</Link>
          </p>
        )}
      </Blok>

      <Blok titel="Rankgeschiedenis">
        {ranks.length ? (
          <ul className="space-y-1 text-sm">
            {ranks.map((r, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span><span className="text-tekst-3">{r.from_rank ?? "—"}</span> → <span className="text-tekst">{r.to_rank}</span></span>
                <span className="shrink-0 text-hulp text-tekst-3">{toonTijd(r.changed_at, "datum")} · {bronTekst(r.source)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-tekst-3">Nog geen rankwijzigingen bekend.</p>}
      </Blok>

      {namen.length > 0 && (
        <Blok titel="Eerdere namen">
          <ul className="space-y-1 text-sm">
            {namen.map((n, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span><span className="text-tekst-3">{n.oude_rsn}</span> → <span className="text-tekst">{n.nieuwe_rsn}</span></span>
                <span className="shrink-0 text-hulp text-tekst-3">{toonTijd(n.gewijzigd_op, "datum")}</span>
              </li>
            ))}
          </ul>
        </Blok>
      )}

      <Blok titel="Events gewonnen">
        {winsten.length ? (
          <ul className="space-y-1.5 text-sm">
            {winsten.map((w) => (
              <li key={w.event_id} className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2"><Plek positie={w.positie} />
                  <span className="truncate">{metSoort(w.type, w.titel)}</span></span>
                <span className="shrink-0 text-hulp text-tekst-3">
                  {w.prijs ? <>{w.prijs} · {w.uitgekeerd ? "uitgekeerd" : <span className="text-let-op">nog uitkeren</span>}</> : w.einde ? toonTijd(w.einde, "datum") : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-tekst-3">Nog geen podiumplek.</p>}
      </Blok>
    </div>
  );
}
