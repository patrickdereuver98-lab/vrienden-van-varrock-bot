import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { startOpdracht } from "@/lib/acties";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { volgendeRankup } from "@/lib/domein/ranks";
import { geleden, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";
import { botOnline, syncAchter } from "@/lib/status";
import { checkSupabase, checkWom, type Check, type CheckStaat } from "@/lib/verbindingen";

export const metadata: Metadata = { title: "Verbindingen & taken" };

const TAKEN = [
  { soort: "wom_sync", titel: "WOM-sync", uitleg: "Leden en levels nu ophalen bij Wise Old Man (meldt nieuwe 99's)." },
  { soort: "rankcheck", titel: "Rank-check", uitleg: "Nu controleren wie genoeg dagen heeft voor een rank-up." },
  { soort: "commands_sync", titel: "Slash-commands registreren", uitleg: "Nodig als commands in Discord ontbreken na een update." },
  { soort: "test_bericht", titel: "Testbericht", uitleg: "Stuurt een bericht naar #bot-logs om te zien of de bot werkt." },
];
const LABEL = Object.fromEntries(TAKEN.map((t) => [t.soort, t.titel]));
const STATUS_KLEUR: Record<string, BadgeSoort> = { wachtend: "neutraal", bezig: "waarschuwing", klaar: "goed", fout: "fout" };

const STAAT: Record<CheckStaat, BadgeSoort> = { ok: "goed", probleem: "fout", optioneel: "waarschuwing", onbekend: "neutraal" };

function CheckRegel({ check }: { check: Check }) {
  return (
    <li className="flex items-start justify-between gap-4 py-3">
      <div>
        <div className="font-medium text-slate-100">{check.naam}</div>
        <div className="text-sm text-slate-400">{check.detail}</div>
      </div>
      <Badge soort={STAAT[check.staat]}>{check.staat}</Badge>
    </li>
  );
}

export default async function VerbindingenPagina() {
  await vereisBeheerder();
  const [inst, status, opdrachten, leden, tiers, supabase] = await Promise.all([
    data.instellingen(), data.botStatus(), data.opdrachten(15), data.leden(), data.rankTiers(), checkSupabase(),
  ]);
  const wom = await checkWom(Number(inst.wom_group_id) || 24359);
  const online = botOnline(status);

  const checks: Check[] = [
    {
      naam: "Discord-bot", staat: !status ? "onbekend" : online ? "ok" : "probleem",
      detail: status
        ? `${online ? "Online" : "Offline"} · laatst gezien ${geleden(status.laatst_gezien)}`
          + (status.guild_naam ? ` · server “${status.guild_naam}”` : "")
          + (status.latency_ms != null ? ` · ${status.latency_ms} ms` : "")
          + (status.aantal_commands != null ? ` · ${status.aantal_commands} commands` : "")
        : "Nog nooit gezien: de bot draait nog niet of is nog niet bijgewerkt.",
    },
    supabase,
    wom,
    {
      naam: "Gemini (AI-teksten)", staat: !status ? "onbekend" : status.gemini_actief ? "ok" : "optioneel",
      detail: status?.gemini_actief ? "Sleutel ingesteld, de bot schrijft felicitaties met AI."
        : status ? "Geen sleutel: de bot gebruikt de vaste teksten." : "Onbekend tot de bot online is.",
    },
    {
      naam: "Wise Old Man API-sleutel", staat: !status ? "onbekend" : status.wom_api_key ? "ok" : "optioneel",
      detail: !status ? "Onbekend tot de bot online is."
        : status.wom_api_key ? "Ingesteld (hogere limiet, snellere sync)." : "Niet ingesteld: werkt, maar syncs zijn trager.",
    },
  ];

  // Wat moet er gedraaid worden?
  const laatsteSync = inst.last_wom_sync as string | null;
  const achter = syncAchter(laatsteSync, Number(inst.sync_interval_minutes) || 60);
  const vandaag = vandaagLokaal();
  const wachtend = leden.filter((l) => l.status !== "verlaten")
    .filter((l) => (volgendeRankup(l, tiers)?.datum ?? "9999") <= vandaag).length;
  const zonderKanaal = ["events", "ranks", "gz", "bot_logs"].filter((k) => !inst[`channel_${k}`]);

  return (
    <>
      <PaginaKop titel="Verbindingen & taken" uitleg="Werken alle koppelingen, en wat moet er nog gebeuren? Taken zet je hier klaar; de bot voert ze binnen 30 seconden uit." />
      <div className="grid gap-6 xl:grid-cols-2">
        <Kaart titel="Verbindingen">
          <ul className="divide-y divide-paneel-rand/60">{checks.map((c) => <CheckRegel key={c.naam} check={c} />)}</ul>
        </Kaart>

        <Kaart titel="Aandachtspunten">
          <ul className="space-y-3 text-sm">
            <li>{achter ? "⚠️" : "✅"} Laatste WOM-sync: {laatsteSync ? `${toonTijd(laatsteSync)} (${geleden(laatsteSync)})` : "nog nooit"}
              {achter && <span className="text-amber-300"> · achter op schema, start een WOM-sync</span>}</li>
            <li>{wachtend ? "⚠️" : "✅"} {wachtend} {wachtend === 1 ? "lid wacht" : "leden wachten"} op een rank-up
              {wachtend > 0 && <span className="text-amber-300"> · draai een rank-check</span>}</li>
            <li>{zonderKanaal.length ? "⚠️" : "✅"} Kanalen: {zonderKanaal.length
              ? <span className="text-amber-300">nog niet ingesteld voor {zonderKanaal.map((k) => `#${k}`).join(", ")}</span>
              : "alles ingesteld"}</li>
            <li>{inst.test_mode !== false ? "🧪 Testmodus staat aan" : "✅ Testmodus staat uit"}</li>
          </ul>
        </Kaart>

        <Kaart titel="Taken starten" className="xl:col-span-2">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {TAKEN.map((t) => (
              <ActieFormulier key={t.soort} actie={startOpdracht} className="flex flex-col rounded-md border border-paneel-rand p-4">
                <input type="hidden" name="soort" value={t.soort} />
                <div className="font-medium text-white">{t.titel}</div>
                <p className="mb-3 mt-1 flex-1 text-sm text-slate-400">{t.uitleg}</p>
                <div><Knop variant="secundair" uit={!online}>Starten</Knop></div>
              </ActieFormulier>
            ))}
          </div>
          {!online && <p className="mt-3 text-sm text-amber-300">De bot is offline; taken starten kan zodra hij weer draait.</p>}
        </Kaart>

        <Kaart titel="Recente taken" className="xl:col-span-2">
          <Tabel koppen={["Aangevraagd", "Taak", "Door", "Status", "Resultaat"]} leeg={!opdrachten.length}>
            {opdrachten.map((o) => (
              <tr key={o.id}>
                <td className="whitespace-nowrap text-slate-400">{toonTijd(o.created_at, "seconden")}</td>
                <td>{LABEL[o.soort] ?? o.soort}</td>
                <td className="text-slate-400">{o.aangevraagd_door ?? "—"}</td>
                <td><Badge soort={STATUS_KLEUR[o.status]}>{o.status}</Badge></td>
                <td className="whitespace-pre-wrap text-slate-300">{o.resultaat ?? ""}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      </div>
    </>
  );
}
