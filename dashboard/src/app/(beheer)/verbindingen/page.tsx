import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { startOpdracht } from "@/lib/acties";
import { laadAandacht } from "@/lib/aandacht-laden";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { geleden, toonTijd } from "@/lib/domein/tijd";
import { checkSupabase, checkWom, type Check, type CheckStaat } from "@/lib/verbindingen";

export const metadata: Metadata = { title: "Status" };

const TAKEN = [
  { soort: "wom_sync", titel: "WOM-sync", uitleg: "Leden en levels nu ophalen bij Wise Old Man (meldt nieuwe 99's)." },
  { soort: "rankcheck", titel: "Rank-check", uitleg: "Nu controleren wie genoeg dagen heeft voor een rank-up." },
  { soort: "commands_sync", titel: "Slash-commands registreren", uitleg: "Nodig als commands in Discord ontbreken na een update." },
  { soort: "test_bericht", titel: "Testbericht", uitleg: "Stuurt een bericht naar #bot-logs om te zien of de bot werkt." },
];
const LABEL: Record<string, string> = { ...Object.fromEntries(TAKEN.map((t) => [t.soort, t.titel])), event_bericht: "Eventbericht (AI)", rol_sync: "Discord-rol bijwerken", rank_vinken: "Rank-ups afvinken" };
const STATUS_KLEUR: Record<string, BadgeSoort> = { wachtend: "neutraal", bezig: "waarschuwing", klaar: "goed", fout: "fout" };

const RUN_SOORTEN: Record<string, string> = { wom_sync: "WOM-sync", excel_import: "Excel-import", rank_check: "Rank-check" };
const DETAIL_LABELS: Record<string, string> = {
  wom_leden: "leden in WOM", nieuw: "nieuw", niet_meer_in_wom: "uit WOM", teruggekeerd: "terug",
  accounts: "accounts", baseline: "nulmeting", nieuwe_mijlpalen: "nieuwe 99's/max",
};

/** Sync-resultaat in gewone taal; een foutmelding zonder technische paden. */
function runDetails(details: Record<string, unknown> | null): string {
  if (!details) return "";
  if (typeof details.fout === "string") {
    return /429|limiet/i.test(details.fout)
      ? "Wise Old Man had het te druk (limiet bereikt)"
      : details.fout.replace(/WOM \/[^ ]+ /, "Wise Old Man ");
  }
  return Object.entries(details).filter(([, v]) => v !== 0)
    .map(([k, v]) => `${v} ${DETAIL_LABELS[k] ?? k}`).join(" · ");
}

const STAAT: Record<CheckStaat, BadgeSoort> = { ok: "goed", probleem: "fout", optioneel: "waarschuwing", onbekend: "neutraal" };

function CheckRegel({ check }: { check: Check }) {
  return (
    <li className="flex items-start justify-between gap-4 py-3">
      <div>
        <div className="font-medium text-tekst">{check.naam}</div>
        <div className="text-sm text-tekst-2">{check.detail}</div>
      </div>
      <Badge soort={STAAT[check.staat]}>{check.staat}</Badge>
    </li>
  );
}

export default async function VerbindingenPagina() {
  await vereisBeheerder();
  const toegang = await huidigeToegang();
  const admin = toegang.soort === "toegang" && toegang.rol === "admin";
  const [{ inst, status, runs, online }, opdrachten, supabase] = await Promise.all([
    laadAandacht(admin), data.opdrachten(15), checkSupabase(),
  ]);
  const wom = await checkWom(Number(inst.wom_group_id) || 24359);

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

  return (
    <>
      <PaginaKop titel="Status" uitleg="Werken alle koppelingen, en wat deed de bot? Taken zet je hier klaar; de bot voert ze binnen 30 seconden uit." />
      <div className="grid gap-6 xl:grid-cols-2">
        <Kaart titel="Verbindingen">
          <ul className="divide-y divide-paneel-rand/60">{checks.map((c) => <CheckRegel key={c.naam} check={c} />)}</ul>
        </Kaart>

        <Kaart titel="Taken starten" uitleg="Wat er nu aandacht nodig heeft, staat onder Nu nodig op het overzicht.">
          <div className="grid gap-4 sm:grid-cols-2">
            {TAKEN.map((t) => (
              <ActieFormulier key={t.soort} actie={startOpdracht} className="flex flex-col rounded-lg border border-paneel-rand p-4">
                <input type="hidden" name="soort" value={t.soort} />
                <div className="font-medium text-white">{t.titel}</div>
                <p className="mb-3 mt-1 flex-1 text-sm text-tekst-2">{t.uitleg}</p>
                <div><Knop variant="secundair" uit={!online}>Starten</Knop></div>
              </ActieFormulier>
            ))}
          </div>
          {!online && <p className="mt-3 text-sm text-let-op">De bot is offline; taken starten kan zodra hij weer draait.</p>}
        </Kaart>

        <Kaart titel="Recente taken" className="xl:col-span-2">
          <Tabel koppen={["Aangevraagd", "Taak", "Door", "Status", "Resultaat"]} leeg={!opdrachten.length}
            leegTekst="Nog geen opdrachten. Die ontstaan als je in het dashboard iets door de bot laat doen, zoals een bericht plaatsen.">
            {opdrachten.map((o) => (
              <tr key={o.id}>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(o.created_at, "seconden")}</td>
                <td>{LABEL[o.soort] ?? o.soort}</td>
                <td className="text-tekst-2">{o.aangevraagd_door ?? "—"}</td>
                <td><Badge soort={STATUS_KLEUR[o.status]}>{o.status}</Badge></td>
                <td className="whitespace-pre-wrap text-tekst">{o.resultaat ?? ""}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>

        <Kaart titel="Synchronisaties met Wise Old Man" className="xl:col-span-2">
          <Tabel koppen={["Start", "Soort", "Status", "Resultaat"]} leeg={!runs.length}
            leegTekst="Nog geen taken gedraaid. De bot vult dit na de eerste WOM-sync.">
            {runs.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(r.started_at, "kort")}</td>
                <td>{RUN_SOORTEN[r.kind] ?? r.kind}</td>
                <td><Badge soort={r.status === "ok" ? "goed" : r.status === "fout" ? "fout" : "waarschuwing"}>{r.status}</Badge></td>
                <td className="text-hulp text-tekst-2">{runDetails(r.details)}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      </div>
    </>
  );
}
