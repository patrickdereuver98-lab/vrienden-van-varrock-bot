import type { Metadata } from "next";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { KoppelNurse, MainsLijst } from "@/components/NurseKoppeling";
import { RankupVinklijst } from "@/components/RankupVinklijst";
import { Zoekbalk } from "@/components/Zoekbalk";
import { Kaart, LegeStaat, PaginaKop, Tabel } from "@/components/ui";
import { SelecteerAlles } from "@/components/SelecteerAlles";
import { rankKloptZo, rankVerlaagd, teHogeRanks } from "@/lib/acties-rankups";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { mogelijkeMains, nurseRijen } from "@/lib/domein/nurses";
import { teHogeRank, volgendeRankup } from "@/lib/domein/ranks";
import { dagenTussen, geleden, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Ranks" };

function wanneer(dagen: number): string {
  if (dagen <= 0) return "nu";
  if (dagen === 1) return "morgen";
  return `over ${dagen} d`;
}

type Zoek = { q?: string; termijn?: string; rank?: string; weergave?: string };

export default async function RanksPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  // Een zoekopdracht of filter hoort bij "Komend", ook zonder ?weergave (oude links).
  const weergave = p.weergave === "gedaan" || p.weergave === "te-hoog" || p.weergave === "nurses" ? p.weergave
    : p.weergave === "komend" || p.q || p.termijn || p.rank ? "komend" : "doen";
  const waarden = Object.fromEntries(Object.entries({ ...p, weergave }).filter(([, v]) => v)) as Record<string, string>;
  const termijn = Number(p.termijn ?? 30) || 30;
  const [meldingen, leden, tiers, mains] = await Promise.all([
    data.rankupMeldingen(), data.leden(), data.rankTiers(), data.mainKoppelingen(),
  ]);

  const vandaag = vandaagLokaal();
  const alleKomend = leden
    .filter((l) => l.status !== "verlaten")
    .map((l) => {
      const v = volgendeRankup(l, tiers);
      return v && { lid: l, ...v, over: Math.max(0, dagenTussen(vandaag, v.datum)) };
    })
    .filter((r): r is NonNullable<typeof r> => !!r)
    .sort((a, b) => a.datum.localeCompare(b.datum));
  const komend = alleKomend.filter((r) => r.over <= termijn
    && (!p.rank || r.rank === p.rank)
    && bevatAlles(parseZoek(p.q, []).tekst, [r.lid.rsn, r.lid.discord_name, r.lid.current_rank, r.rank]));
  const teHoog = leden
    .map((l) => {
      const t = teHogeRank(l, tiers, vandaag);
      return t && { lid: l, ...t };
    })
    .filter((r): r is NonNullable<typeof r> => !!r)
    .sort((a, b) => b.tekort - a.tekort);
  const zonderMain = mains ? nurseRijen(leden, mains).filter((r) => !r.main) : [];
  const datums = Object.fromEntries(meldingen.open.map((m) => [m.id, geleden(m.geplaatst)]));
  const WEERGAVEN = [
    ["doen", `Rank-up geven ${meldingen.open.length}`, "/rankups"],
    ["te-hoog", `Te hoog ${teHoog.length}`, "/rankups?weergave=te-hoog"],
    ["nurses", `Nurse zonder main ${zonderMain.length}`, "/rankups?weergave=nurses"],
    ["komend", `Komend ${alleKomend.filter((r) => r.over <= 30).length}`, "/rankups?weergave=komend"],
    ["gedaan", "Gedaan", "/rankups?weergave=gedaan"],
  ] as const;

  return (
    <>
      <PaginaKop titel="Ranks"
        uitleg="Geef de rank in-game. Ziet Wise Old Man de nieuwe rank, dan vinkt de bot hem binnen een uur zelf af; met de hand afvinken kan ook. Rank-ups staan per dag in één bericht in Discord en krijgen ✅ als alles van die dag is afgevinkt. Leden zien hun eigen stand met /mijnrank en de lijst met /rankups." />
      <nav aria-label="Weergave" className="mb-6 flex flex-wrap gap-2">
        {WEERGAVEN.map(([sleutel, label, href]) => (
          <Link key={sleutel} href={href} aria-current={weergave === sleutel ? "true" : undefined}
            className={`flex min-h-10 items-center rounded-full px-4 text-sm font-semibold shadow-vlak ${
              weergave === sleutel ? "bg-tekst text-white" : "bg-paneel text-tekst hover:text-merk"}`}>{label}</Link>
        ))}
      </nav>

      {weergave === "doen" && (
        <div className="space-y-6">
          <Kaart titel={`Rank-up geven (${meldingen.open.length})`} uitleg="Geef de rank in-game. Zodra Wise Old Man hem ziet vinkt de bot hem zelf af; hier afvinken mag ook. Het lid krijgt een DM van de bot.">
            {meldingen.open.length
              ? <RankupVinklijst meldingen={meldingen.open} datums={datums} />
              : <LegeStaat>Alles is bijgewerkt. Nieuwe rank-ups verschijnen hier vanzelf.</LegeStaat>}
          </Kaart>
        </div>
      )}

      {weergave === "te-hoog" && (
          <Kaart titel={`Rank te hoog (${teHoog.length})`} lijst
            uitleg="Te weinig dagen voor de rank. De bot verlaagt nooit zelf: verlaag in-game en klik Verlaagd, of zet de rank vast als het bewust zo is.">
            {/* Het formulier blijft staan, anders verdwijnt de uitkomst zodra er één regel overblijft. */}
            <ActieFormulier id="te-hoog-bulk" actie={teHogeRanks} className="px-5 [&>p]:pb-3">
              <div className={teHoog.length > 1 ? "-mx-5 flex flex-wrap items-center gap-2 border-b border-paneel-rand px-5 py-3" : "hidden"}>
                <SelecteerAlles naam="lid" />
                <span className="ml-auto flex flex-wrap gap-2">
                  <Knop klein naam="besluit" waarde="vast" variant="ghost" bevestig={{
                    vraag: "Aangevinkte ranks vastzetten?", uitleg: "Deze leden krijgen ook geen nieuwe rank-ups meer, tot je de rank losmaakt op de ledenkaart.",
                    ja: "Vastzetten", nee: "Niet doen",
                  }}>Klopt zo</Knop>
                  <Knop klein naam="besluit" waarde="verlaagd" variant="secundair" bevestig={{
                    vraag: "Aangevinkte ranks verlaagd?", uitleg: "Doe dit als je ze in-game hebt verlaagd. Elk lid krijgt de rank die bij de dagen hoort; de bot zet de Discord-rollen om.",
                    ja: "Verlaagd", nee: "Niet doen",
                  }}>Verlaagd</Knop>
                </span>
              </div>
            </ActieFormulier>
            {teHoog.length ? (
              <ul className="divide-y divide-paneel-rand">
                {teHoog.map((r) => {
                  const naam = r.lid.rsn ?? r.lid.discord_name ?? "—";
                  return (
                    <li key={r.lid.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
                      {teHoog.length > 1 && (
                        <input type="checkbox" form="te-hoog-bulk" name="lid" value={`${r.lid.id}|${r.lid.current_rank ?? ""}`}
                          aria-label={`${naam} aanvinken`} className="size-4 accent-schild" />
                      )}
                      <Link href={`/leden?lid=${r.lid.id}`} className="w-40 truncate font-semibold hover:text-merk hover:underline">{naam}</Link>
                      <span className="w-56">{r.lid.current_rank} <span aria-hidden>↓</span><span className="sr-only">hoort</span> <strong>{r.hoort ?? "geen rank"}</strong></span>
                      <span className="min-w-full text-tekst-3 sm:min-w-0 sm:flex-1">
                        {r.dagen} van {r.nodig} dagen, {r.lid.current_rank} mag vanaf {toonTijd(`${r.datum}T12:00:00Z`, "datum")}
                        {r.lid.source === "wom" && " · join-datum geschat"}
                      </span>
                      <span className="flex gap-2">
                        <ActieFormulier actie={rankKloptZo} stil>
                          <input type="hidden" name="id" value={r.lid.id} />
                      <input type="hidden" name="rank" value={r.lid.current_rank ?? ""} />
                          <Knop variant="ghost" bevestig={{
                            vraag: `Rank van ${naam} zo laten?`,
                            uitleg: `${r.lid.current_rank} wordt vastgezet: dit lid krijgt ook geen nieuwe rank-ups meer, tot je de rank losmaakt op de ledenkaart.`,
                            ja: "Vastzetten", nee: "Niet doen",
                          }}>Klopt zo</Knop>
                        </ActieFormulier>
                        {r.hoort && (
                          <ActieFormulier actie={rankVerlaagd} stil>
                            <input type="hidden" name="id" value={r.lid.id} />
                            <Knop variant="secundair" bevestig={{
                              vraag: `${naam} naar ${r.hoort}?`,
                              uitleg: "Doe dit als je de rank in-game hebt verlaagd. De bot zet de Discord-rol om.",
                              ja: "Verlaagd", nee: "Niet doen",
                            }}>Verlaagd</Knop>
                          </ActieFormulier>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="px-5 py-4 text-sm text-tekst-3">Niemand heeft een rank die te hoog is.</p>}
          </Kaart>
      )}

      {weergave === "nurses" && mains && (
            <Kaart titel={`Nurse zonder main (${zonderMain.length})`} lijst uitleg="Een nurse is een alt. Van wie is dit account?">
              <MainsLijst namen={mogelijkeMains(leden, mains).map((l) => l.rsn!)} />
              {zonderMain.length ? (
                <ul className="divide-y divide-paneel-rand">
                  {zonderMain.map(({ nurse }) => (
                    <li key={nurse.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                      <Link href={`/leden?lid=${nurse.id}`} className="font-semibold hover:text-merk hover:underline">{nurse.rsn ?? "Onbekend"}</Link>
                      <KoppelNurse nurse={{ id: nurse.id, rsn: nurse.rsn ?? "Onbekend" }} />
                    </li>
                  ))}
                </ul>
              ) : <p className="px-5 py-4 text-sm text-tekst-3">Alle nurses hebben een main.</p>}
            </Kaart>
      )}

      {weergave === "gedaan" && (
        <Kaart titel="Afgevinkt" uitleg="Laatste 14 dagen.">
          <Tabel koppen={["RSN", "Rank", "Door", "Wanneer"]} leeg={!meldingen.afgevinkt.length} leegTekst="Nog niets afgevinkt.">
            {meldingen.afgevinkt.slice(0, 100).map((m) => (
              <tr key={m.id}>
                <td className="font-medium">{m.member_id && m.rsn
                  ? <Link href={`/leden?lid=${m.member_id}`} className="text-merk hover:underline">{m.rsn}</Link> : m.rsn ?? "—"}</td>
                <td>{m.naar ?? "—"}</td>
                <td className="text-tekst-3">{(m.afgevinkt_door ?? "—").replace(/^(dashboard|discord):/, "")}</td>
                <td className="text-tekst-3">{toonTijd(m.afgevinkt_op, "kort")}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      )}

      {weergave === "komend" && (
        <Kaart titel="Komende rank-ups" uitleg="Op basis van diensttijd. Leden met een vaste rank staan er niet tussen.">
          <Zoekbalk placeholder="Zoek op RSN of rank" waarden={waarden} aantal={komend.length} totaal={p.q || p.termijn || p.rank ? alleKomend.length : undefined}
            eenheid={p.termijn || p.q || p.rank ? "leden" : "leden binnen 30 dagen"} filters={[
              { naam: "termijn", label: "Termijn", opties: [
                { waarde: "7", label: "Binnen 7 dagen" }, { waarde: "14", label: "Binnen 14 dagen" },
                { waarde: "30", label: "Binnen 30 dagen" }, { waarde: "90", label: "Binnen 90 dagen" },
                { waarde: "3650", label: "Alles" },
              ] },
              { naam: "rank", label: "Volgende rank", opties: [...new Set(alleKomend.map((r) => r.rank))]
                .map((r) => ({ waarde: r, label: r })) },
            ]} />
          <Tabel koppen={["RSN", "Nu", "Volgende", "Datum", "Wanneer"]} leeg={!komend.length}
            leegTekst="Niemand in deze periode.">
            {komend.slice(0, 200).map((r) => (
              <tr key={r.lid.id}>
                <td className="font-medium">
                  <Link href={`/leden?lid=${r.lid.id}`} className="text-merk hover:underline">{r.lid.rsn ?? r.lid.discord_name ?? "—"}</Link>
                </td>
                <td>{r.lid.current_rank ?? "—"}</td>
                <td className="text-goud-diep">{r.rank}</td>
                <td>{toonTijd(`${r.datum}T12:00:00Z`, "datum")}</td>
                <td className="text-tekst-3">{wanneer(r.over)}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      )}
    </>
  );
}
