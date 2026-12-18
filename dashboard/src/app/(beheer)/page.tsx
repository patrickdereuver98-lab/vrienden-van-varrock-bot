import type { Metadata } from "next";
import Link from "next/link";

import { Badge, Kaart, Kerncijfer, Melding, PaginaKop, Tabel } from "@/components/ui";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { volgendeRankup } from "@/lib/domein/ranks";
import { geleden, plusDagen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";
import { botOnline } from "@/lib/status";

export const metadata: Metadata = { title: "Overzicht" };

const SOORTEN: Record<string, string> = {
  rank_up: "Rank-up", level_99: "99", max: "Max", welkom: "Welkom", event_aankondiging: "Event aangekondigd",
  event_start: "Event gestart", event_dagelijkse_update: "Tussenstand", event_herinnering_start: "Herinnering start",
  event_herinnering_einde: "Herinnering einde", event_einde: "Uitslag",
};

const RUN_SOORTEN: Record<string, string> = { wom_sync: "WOM-sync", excel_import: "Excel-import", rank_check: "Rank-check" };
const DETAIL_LABELS: Record<string, string> = {
  wom_leden: "leden in WOM", nieuw: "nieuw", niet_meer_in_wom: "uit WOM", teruggekeerd: "terug",
  accounts: "accounts", baseline: "nulmeting", nieuwe_mijlpalen: "nieuwe 99's/max",
};

/** Sync-details in gewone taal; een foutmelding zonder technische paden. */
function runDetails(details: Record<string, unknown> | null): string {
  if (!details) return "";
  if (typeof details.fout === "string") {
    return details.fout.includes("429") || details.fout.includes("limiet")
      ? "Wise Old Man had het te druk (limiet bereikt)"
      : details.fout.replace(/WOM \/[^ ]+ /, "Wise Old Man ");
  }
  return Object.entries(details)
    .filter(([, v]) => v !== 0)
    .map(([k, v]) => `${v} ${DETAIL_LABELS[k] ?? k}`).join(" · ");
}

export default async function OverzichtPagina() {
  await vereisBeheerder();
  const [inst, leden, tiers, events, rankups, meldingen, runs, status] = await Promise.all([
    data.instellingen(), data.leden(), data.rankTiers(), data.events(50), data.recenteRankups(30),
    data.recenteMeldingen(15), data.syncRuns(8), data.botStatus(),
  ]);
  const actief = leden.filter((l) => l.status === "actief");
  const lopend = events.filter((e) => e.status === "gepland" || e.status === "actief");
  const vandaag = vandaagLokaal();
  const grens = plusDagen(vandaag, 14);
  const binnenkort = leden
    .filter((l) => l.status !== "verlaten")
    .flatMap((l) => {
      const r = volgendeRankup(l, tiers);
      return r && r.datum <= grens ? [{ ...r, lid: l }] : [];
    })
    .sort((a, b) => a.datum.localeCompare(b.datum));
  const online = botOnline(status);

  return (
    <>
      <PaginaKop titel="Overzicht" uitleg="De stand van de clan en wat de bot de laatste tijd deed." />
      {inst.test_mode !== false && (
        <Melding soort="waarschuwing">
          🧪 De testmodus staat aan: meldingen gaan naar het testkanaal, nieuwe leden krijgen nog geen DM en de bot
          past geen rollen aan. Uitzetten kan bij <Link className="underline" href="/instellingen">Bot-instellingen</Link>.
        </Melding>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1">
        <Kerncijfer label="Bot" waarde={online ? "🟢 Online" : "🔴 Offline"}
          toelichting={status ? `Laatst gezien ${geleden(status.laatst_gezien)}` : "Nog nooit gezien"} />
        <Kerncijfer label="Actieve leden" waarde={actief.length} />
        <Kerncijfer label="Gekoppeld aan Discord" waarde={actief.filter((l) => l.discord_id).length}
          toelichting={`${leden.filter((l) => l.status === "koppeling_nodig").length} nog koppelen`} />
        <Kerncijfer label="Events" waarde={lopend.length} toelichting="gepland of bezig" />
        <Kerncijfer label="Laatste WOM-sync" waarde={toonTijd(inst.last_wom_sync as string | null, "kort")} />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Kaart titel="Rank-ups (laatste 30 dagen)">
          <Tabel koppen={["Wanneer", "RSN", "Van", "Naar", "Door"]} leeg={!rankups.length}>
            {rankups.map((r, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap text-slate-400">{toonTijd(r.op, "kort")}</td>
                <td className="font-medium">{r.rsn ?? "?"}</td><td>{r.van ?? "—"}</td><td>{r.naar}</td>
                <td><Badge soort={r.door === "bot" ? "goud" : "neutraal"}>{r.door}</Badge></td>
              </tr>
            ))}
          </Tabel>
        </Kaart>

        <Kaart titel={`Rank-ups: te laat en komende 14 dagen (${binnenkort.length})`}>
          <Tabel koppen={["Vanaf", "RSN", "Nu", "Wordt", ""]} leeg={!binnenkort.length}>
            {binnenkort.slice(0, 25).map((b) => (
              <tr key={b.lid.id}>
                <td className="whitespace-nowrap text-slate-400">{toonTijd(`${b.datum}T12:00:00Z`, "datum")}</td>
                <td className="font-medium">{b.lid.rsn ?? "?"}</td><td>{b.lid.current_rank}</td><td>{b.rank}</td>
                <td>{b.datum <= vandaag ? <Badge soort="waarschuwing">te laat</Badge> : <Badge>gepland</Badge>}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>

        <Kaart titel="Laatste meldingen van de bot">
          <Tabel koppen={["Wanneer", "Soort", "Wie/wat"]} leeg={!meldingen.length}>
            {meldingen.map((m) => (
              <tr key={m.dedupe_key}>
                <td className="whitespace-nowrap text-slate-400">{toonTijd(m.created_at, "kort")}</td>
                <td>{m.dedupe_key.startsWith("test:") && "🧪 "}{SOORTEN[m.kind] ?? m.kind}</td>
                <td>{String(m.payload?.rsn ?? m.payload?.naar ?? "—")}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>

        <Kaart titel="Synchronisaties">
          <Tabel koppen={["Start", "Soort", "Status", "Details"]} leeg={!runs.length}>
            {runs.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-slate-400">{toonTijd(r.started_at, "kort")}</td>
                <td>{RUN_SOORTEN[r.kind] ?? r.kind}</td>
                <td><Badge soort={r.status === "ok" ? "goed" : r.status === "fout" ? "fout" : "waarschuwing"}>{r.status}</Badge></td>
                <td className="text-xs text-slate-400">{runDetails(r.details)}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      </div>
    </>
  );
}
