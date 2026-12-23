import { Check as Check_, CircleHelp, TriangleAlert, X } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, PaginaKop, Tabel, type BadgeSoort } from "@/components/ui";
import { startOpdracht } from "@/lib/acties";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { toonTijd } from "@/lib/domein/tijd";
import { totaal } from "@/lib/domein/koppelingen";
import { nogIngepland } from "@/lib/domein/inplannen";
import { OPDRACHT_LABEL } from "@/lib/domein/opdrachten";
import { botOnline } from "@/lib/status";
import { laadChecks, type Check, type CheckStaat } from "@/lib/verbindingen";

export const metadata: Metadata = { title: "Status" };

const TAKEN = [
  { soort: "wom_sync", titel: "WOM-sync", uitleg: "Leden en levels nu ophalen bij Wise Old Man (meldt nieuwe 99's)." },
  { soort: "rankcheck", titel: "Rank-check", uitleg: "Nu controleren wie genoeg dagen heeft voor een rank-up." },
  { soort: "commands_sync", titel: "Slash-commands registreren", uitleg: "Nodig als commands in Discord ontbreken na een update." },
  { soort: "test_bericht", titel: "Testbericht", uitleg: "Stuurt een bericht naar #bot-logs om te zien of de bot werkt." },
];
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

async function CheckLijst({ checks }: { checks: Promise<Check[]> }) {
  return <ul className="divide-y divide-paneel-rand/60">{(await checks).map((c) => <CheckRegel key={c.naam} check={c} />)}</ul>;
}

/** Het antwoord op "werkt alles?", boven alles. */
async function Uitslag({ checks: onderweg, online }: { checks: Promise<Check[]>; online: boolean }) {
  const checks = await onderweg;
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

export default async function VerbindingenPagina() {
  await vereisBeheerder();
  const [inst, status, runs, opdrachten] = await Promise.all([
    data.instellingen(), data.botStatus(), data.syncRuns(5), data.opdrachten(15),
  ]);
  const online = botOnline(status);
  // Wise Old Man en de wiki antwoorden soms traag: de rest van de pagina wacht daar niet op.
  const checks = laadChecks(inst, status);

  return (
    <>
      <PaginaKop titel="Status" uitleg="Werken alle koppelingen, en wat deed de bot? De bot controleert ze elke 10 minuten en meldt een storing één keer in #bot-logs. Taken zet je hier klaar; de bot voert ze binnen 30 seconden uit." />
      <Suspense fallback={<div aria-hidden className="mb-8 h-24 animate-pulse rounded-2xl bg-paneel shadow-vlak motion-reduce:animate-none sm:h-26" />}>
        <Uitslag checks={checks} online={online} />
      </Suspense>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Kaart titel="Verbindingen">
          <Suspense fallback={<p role="status" className="min-h-96 py-3 text-sm text-tekst-3">Verbindingen controleren…</p>}>
            <CheckLijst checks={checks} />
          </Suspense>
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

        <Kaart className="xl:col-span-2">
          <details>
          <summary className="cursor-pointer text-sm font-semibold">Recente taken</summary>
          <div className="mt-3">
          <Tabel koppen={["Aangevraagd", "Taak", "Door", "Status", "Resultaat"]} leeg={!opdrachten.length}
            leegTekst="Nog geen opdrachten. Die ontstaan als je in het dashboard iets door de bot laat doen, zoals een bericht plaatsen.">
            {opdrachten.map((o) => {
              const later = o.status === "wachtend" && !!o.uitvoeren_vanaf && nogIngepland(o.uitvoeren_vanaf);
              return (
              <tr key={o.id}>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(o.created_at, "seconden")}</td>
                <td>{OPDRACHT_LABEL[o.soort] ?? o.soort}</td>
                <td className="text-tekst-2">{o.aangevraagd_door ?? "—"}</td>
                <td><Badge soort={STATUS_KLEUR[o.status]}>{later ? "ingepland" : o.status}</Badge></td>
                <td className="whitespace-pre-wrap text-tekst">{later ? `Gaat op ${toonTijd(o.uitvoeren_vanaf, "kort")}` : o.resultaat ?? ""}</td>
              </tr>
              );
            })}
          </Tabel>
          </div>
          </details>
        </Kaart>

        <Kaart className="xl:col-span-2">
          <details>
          <summary className="cursor-pointer text-sm font-semibold">Synchronisaties met Wise Old Man</summary>
          <div className="mt-3">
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
          </div>
          </details>
        </Kaart>
      </div>
    </>
  );
}
