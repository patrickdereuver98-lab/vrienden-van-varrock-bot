import type { Metadata } from "next";
import Link from "next/link";

import { RankupVinklijst } from "@/components/RankupVinklijst";
import { Zoekbalk } from "@/components/Zoekbalk";
import { Badge, Kaart, LegeStaat, PaginaKop, Tabel } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { teHogeRank, volgendeRankup } from "@/lib/domein/ranks";
import { dagenTussen, geleden, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Rank-ups" };

function wanneer(dagen: number): string {
  if (dagen <= 0) return "vandaag";
  if (dagen === 1) return "morgen";
  return `over ${dagen} d`;
}

export default async function RankupsPagina({ searchParams }: { searchParams: Promise<{ q?: string; termijn?: string; rank?: string }> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const waarden = Object.fromEntries(Object.entries(p).filter(([, v]) => v)) as Record<string, string>;
  const termijn = Number(p.termijn ?? 30) || 30;
  const [meldingen, leden, tiers] = await Promise.all([data.rankupMeldingen(), data.leden(), data.rankTiers()]);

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
  const datums = Object.fromEntries(meldingen.open.map((m) => [m.id, geleden(m.geplaatst)]));

  return (
    <>
      <PaginaKop titel="Rank-ups"
        uitleg="Geef de rank in-game. Ziet Wise Old Man de nieuwe rank, dan vinkt de bot hem binnen een uur zelf af; met de hand afvinken kan ook. Rank-ups staan per dag in één bericht in Discord en krijgen ✅ als alles van die dag is afgevinkt. Leden zien hun eigen stand met /mijnrank en de lijst met /rankups." />
      <div className="grid gap-6 xl:grid-cols-5">
        <Kaart titel={`Af te vinken (${meldingen.open.length})`} className="xl:col-span-3"
          uitleg="Rank-ups die de bot in Discord heeft gemeld en die nog in-game gegeven moeten worden. Na het afvinken krijgt het lid een DM van de bot.">
          {meldingen.open.length
            ? <RankupVinklijst meldingen={meldingen.open} datums={datums} />
            : <LegeStaat>Alles is bijgewerkt. Nieuwe rank-ups verschijnen hier vanzelf.</LegeStaat>}
        </Kaart>
        <Kaart titel="Recent afgevinkt" className="xl:col-span-2" uitleg="Laatste 14 dagen.">
          <Tabel koppen={["RSN", "Rank", "Door", "Wanneer"]} leeg={!meldingen.afgevinkt.length}
            leegTekst="Nog niets afgevinkt.">
            {meldingen.afgevinkt.slice(0, 30).map((m) => (
              <tr key={m.id}>
                <td className="font-medium">{m.member_id && m.rsn
                  ? <Link href={`/leden?lid=${m.member_id}`} className="text-goud-licht hover:underline">{m.rsn}</Link> : m.rsn ?? "—"}</td>
                <td>{m.naar ?? "—"}</td>
                <td className="text-tekst-3">{(m.afgevinkt_door ?? "—").replace(/^(dashboard|discord):/, "")}</td>
                <td className="text-tekst-3">{toonTijd(m.afgevinkt_op, "kort")}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      </div>
      <div className="mt-6">
        <Kaart id="te-hoog" titel={`Te hoge ranks (${teHoog.length})`}
          uitleg="Deze leden hebben hun rank, maar nog niet de dagen die erbij horen. De bot verlaagt nooit zelf een rank. Klopt het niet, klik dan op de naam en kies de juiste rank. Is het bewust zo, zet de rank dan vast; dan verdwijnt het lid hier.">
          <Tabel koppen={["RSN", "Rank nu", "Hoort bij de dagen", "Dagen in clan", "Tekort", "Rank klopt vanaf"]} leeg={!teHoog.length}
            leegTekst="Niemand heeft een rank die te hoog is.">
            {teHoog.map((r) => (
              <tr key={r.lid.id}>
                <td className="font-medium">
                  <Link href={`/leden?lid=${r.lid.id}`} className="text-goud-licht hover:underline">{r.lid.rsn ?? r.lid.discord_name ?? "—"}</Link>
                </td>
                <td><Badge soort="waarschuwing">{r.lid.current_rank}</Badge></td>
                <td>{r.hoort ?? "nog geen rank"}</td>
                <td>{dagenTussen(r.lid.joined_clan_at!.slice(0, 10), vandaag)}</td>
                <td>{r.tekort} {r.tekort === 1 ? "dag" : "dagen"}</td>
                <td className="text-tekst-3">{toonTijd(`${r.datum}T12:00:00Z`, "datum")}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      </div>
      <div className="mt-6">
        <Kaart titel="Komende rank-ups" uitleg="Op basis van diensttijd. Leden met een vaste rank staan er niet tussen.">
          <Zoekbalk placeholder="Zoek op RSN of rank" waarden={waarden} aantal={komend.length} totaal={alleKomend.length}
            eenheid="leden" filters={[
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
                  <Link href={`/leden?lid=${r.lid.id}`} className="text-goud-licht hover:underline">{r.lid.rsn ?? r.lid.discord_name ?? "—"}</Link>
                </td>
                <td>{r.lid.current_rank ?? "—"}</td>
                <td className="text-goud">{r.rank}</td>
                <td>{toonTijd(`${r.datum}T12:00:00Z`, "datum")}</td>
                <td className="text-tekst-3">{wanneer(r.over)}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      </div>
    </>
  );
}
