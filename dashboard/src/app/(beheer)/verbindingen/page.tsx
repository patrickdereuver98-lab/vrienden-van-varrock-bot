import { Check as Check_, CircleHelp, TriangleAlert, X } from "lucide-react";
import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { startOpdracht } from "@/lib/acties";
import { laadAandacht } from "@/lib/aandacht-laden";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { toonTijd } from "@/lib/domein/tijd";
import { uitnodigingsLink } from "@/lib/domein/uitnodiging";
import { totaal } from "@/lib/domein/koppelingen";
import { laadChecks, type Check, type CheckStaat } from "@/lib/verbindingen";

export const metadata: Metadata = { title: "Status" };

const TAKEN = [
  { soort: "wom_sync", titel: "WOM-sync", uitleg: "Leden en levels nu ophalen bij Wise Old Man (meldt nieuwe 99's)." },
  { soort: "rankcheck", titel: "Rank-check", uitleg: "Nu controleren wie genoeg dagen heeft voor een rank-up." },
  { soort: "commands_sync", titel: "Slash-commands registreren", uitleg: "Nodig als commands in Discord ontbreken na een update." },
  { soort: "test_bericht", titel: "Testbericht", uitleg: "Stuurt een bericht naar #bot-logs om te zien of de bot werkt." },
];
const LABEL: Record<string, string> = { ...Object.fromEntries(TAKEN.map((t) => [t.soort, t.titel])), event_bericht: "Eventbericht plaatsen", ai_concept: "AI-concept schrijven", rol_sync: "Discord-rol bijwerken", rank_vinken: "Rank-ups afvinken", server_lijsten: "Kanalen en rollen ophalen", event_bijwerken: "Event bijwerken in Discord" };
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
  // Lijsten met namen (wie erbij kwam of wegging) staan op het Overzicht; hier alleen de aantallen.
  return Object.entries(details).filter(([, v]) => v !== 0 && typeof v !== "object")
    .map(([k, v]) => `${v} ${DETAIL_LABELS[k] ?? k}`).join(" · ");
}

const TEKEN: Record<CheckStaat, { icoon: typeof Check_; kleur: string; woord: string }> = {
  ok: { icoon: Check_, kleur: "text-goed", woord: "werkt" },
  probleem: { icoon: X, kleur: "text-fout", woord: "probleem" },
  optioneel: { icoon: TriangleAlert, kleur: "text-let-op", woord: "let op" },
  onbekend: { icoon: CircleHelp, kleur: "text-tekst-3", woord: "onbekend" },
};

function CheckRegel({ check }: { check: Check }) {
  const { icoon: Icoon, kleur, woord } = TEKEN[check.staat];
  return (
    <li className="flex items-start gap-3 py-3">
      <Icoon aria-hidden className={`mt-0.5 size-5 shrink-0 ${kleur}`} />
      <div className="min-w-0">
        <div className="font-semibold text-tekst">{check.naam}<span className="sr-only">: {woord}</span></div>
        <div className="break-words text-hulp text-tekst-3">{check.detail}</div>
      </div>
    </li>
  );
}

/** Het antwoord op "werkt alles?", boven alles. */
function Uitslag({ checks, online }: { checks: Check[]; online: boolean }) {
  const stuk = checks.filter((c) => c.staat === "probleem");
  const uitslag = totaal(checks);
  const Icoon = { ok: Check_, "let-op": TriangleAlert, probleem: X }[uitslag];
  const kleur = { ok: "bg-goed/10 text-goed", "let-op": "bg-let-op/10 text-let-op", probleem: "bg-fout/10 text-fout" }[uitslag];
  return (
    <section aria-label="Samenvatting" className="mb-8 flex items-center gap-5 rounded-2xl bg-paneel p-5 shadow-vlak sm:p-6">
      <span className={`flex size-14 shrink-0 items-center justify-center rounded-xl ${kleur}`}>
        <Icoon aria-hidden className="size-7" />
      </span>
      <div className="min-w-0">
        <h2 className="breed text-2xl text-tekst">
          {uitslag === "ok" ? "Alles werkt" : uitslag === "let-op" ? "Niet alles is in orde" : stuk.length === 1 ? `${stuk[0].naam} werkt niet` : `${stuk.length} verbindingen werken niet`}
        </h2>
        <p className="mt-1 text-sm text-tekst-3">
          {uitslag === "ok" ? "" : "Hieronder staat per verbinding wat er aan de hand is. "}
          {online ? "Bij een storing meldt de bot dat één keer in #bot-logs." : "De bot is niet online, dus hij meldt nu geen storingen."}
        </p>
      </div>
    </section>
  );
}

/** Uitnodigingslink voor een (andere) Discord-server, plus in welke server(s) de bot nu zit. */
function BotToevoegen({ status }: { status: data.BotStatus | null }) {
  const link = uitnodigingsLink(status?.application_id);
  const servers = status?.servers ?? [];
  return (
    <Kaart titel="Bot toevoegen aan een server" className="xl:col-span-2"
      uitleg="Opent Discord: kies de server en klik op Autoriseren. Je hebt daar het recht Server beheren nodig. De bot krijgt alleen de rechten die hij gebruikt.">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="text-sm text-tekst-2">
          {servers.length ? (
            <>
              <p>De bot zit nu in: {servers.map((s) => s.naam).join(", ")}.</p>
              {status?.guild_naam && <p className="mt-1">Hij werkt in <span className="text-tekst">{status.guild_naam}</span>.</p>}
              {servers.length > 1 && (
                <p className="mt-1 text-let-op">Kies onder Instellingen &gt; Staff en server in welke server de bot werkt.</p>
              )}
            </>
          ) : (
            <p>{status?.guild_naam ? `De bot werkt nu in ${status.guild_naam}.` : "Nog niet bekend in welke server de bot zit."}</p>
          )}
        </div>
        {link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className="knop-primair shrink-0">Bot toevoegen</a>
        ) : (
          <p className="text-sm text-tekst-2 sm:max-w-xs">De knop verschijnt zodra de bijgewerkte bot draait; hij meldt dan zijn app-id.</p>
        )}
      </div>
    </Kaart>
  );
}

export default async function VerbindingenPagina() {
  await vereisBeheerder();
  const toegang = await huidigeToegang();
  const admin = toegang.soort === "toegang" && toegang.rol === "admin";
  const [{ inst, status, runs, online }, opdrachten] = await Promise.all([laadAandacht(admin), data.opdrachten(15)]);
  const checks = await laadChecks(inst, status);

  return (
    <>
      <PaginaKop titel="Status" uitleg="Werken alle koppelingen, en wat deed de bot? De bot controleert ze elke 10 minuten en meldt een storing één keer in #bot-logs. Taken zet je hier klaar; de bot voert ze binnen 30 seconden uit." />
      <Uitslag checks={checks} online={online} />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Kaart titel="Verbindingen">
          <ul className="divide-y divide-paneel-rand/60">{checks.map((c) => <CheckRegel key={c.naam} check={c} />)}</ul>
        </Kaart>

        <Kaart titel="Nu laten doen">
          <ul className="divide-y divide-paneel-rand/60">
            {TAKEN.map((t) => (
              <li key={t.soort} className="py-3">
                <ActieFormulier actie={startOpdracht}>
                  <input type="hidden" name="soort" value={t.soort} />
                  <div className="flex items-center gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-tekst">{t.titel}</div>
                      <p className="text-hulp text-tekst-3">{t.uitleg}</p>
                    </div>
                    <Knop variant="secundair" uit={!online}>Start</Knop>
                  </div>
                </ActieFormulier>
              </li>
            ))}
          </ul>
          {!online && <p className="mt-3 text-sm text-let-op">De bot is offline; dit kan zodra hij weer draait.</p>}
        </Kaart>

        <BotToevoegen status={status} />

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
