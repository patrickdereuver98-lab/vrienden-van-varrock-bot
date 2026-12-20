import type { Metadata } from "next";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BingoStatus } from "@/components/Bingo";
import { Kaart, LegeStaat, Melding, PaginaKop } from "@/components/ui";
import { maakBingo } from "@/lib/acties-bingo";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { MAX_GROOTTE, MIN_GROOTTE, winnaarTekst } from "@/lib/domein/bingo";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "PvM-bingo" };

export default async function BingoPagina() {
  await vereisBeheerder();
  const [bingos, inst] = await Promise.all([data.bingos(), data.instellingen()]);
  const lopend = bingos.filter((b) => b.status !== "afgelopen");
  const afgelopen = bingos.filter((b) => b.status === "afgelopen");
  const groottes = Array.from({ length: MAX_GROOTTE - MIN_GROOTTE + 1 }, (_, i) => MIN_GROOTTE + i);

  return (
    <>
      <PaginaKop titel="PvM-bingo"
        uitleg="Maak een kaart met drops en verdeel de clan in teams. Leden plaatsen een screenshot van hun drop in #bingo; Gemini herkent de drop en de bot vinkt het vakje af en stuurt de nieuwe kaart terug. Twijfelt de AI, dan beoordeel je het hier." />
      {!inst.channel_bingo && (
        <Melding soort="waarschuwing">
          Er is nog geen #bingo-kanaal ingesteld. Doe dat bij <Link href="/instellingen?tab=kanalen" className="underline">Instellingen</Link> of
          in Discord met <code>/config kanaal bingo</code>. In testmodus luistert de bot in #test.
        </Melding>
      )}
      <div className="grid gap-6 xl:grid-cols-[20rem_minmax(0,1fr)]">
        <Kaart titel="Nieuwe bingo" id="nieuwe-bingo" className="xl:self-start">
          <ActieFormulier actie={maakBingo} className="space-y-4">
            <div>
              <label className="label" htmlFor="titel">Titel</label>
              <input id="titel" name="titel" required maxLength={80} placeholder="bv. Winterbingo" className="veld" />
            </div>
            <div>
              <label className="label" htmlFor="grootte">Kaart</label>
              <select id="grootte" name="grootte" defaultValue="5" className="veld">
                {groottes.map((g) => <option key={g} value={g}>{g} × {g} ({g * g} drops)</option>)}
              </select>
            </div>
            <Knop>Bingo aanmaken</Knop>
          </ActieFormulier>
        </Kaart>
        <Kaart titel="Bingo's">
          {lopend.length ? (
            <ul className="divide-y divide-paneel-rand/70">
              {lopend.map((b) => (
                <li key={b.id}>
                  <Link href={`/bingo/${b.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-white">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-white">{b.titel}</span>
                      <span className="text-hulp text-tekst-3">{b.grootte} × {b.grootte} · aangemaakt {toonTijd(b.created_at, "kort")}</span>
                    </span>
                    <BingoStatus status={b.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <LegeStaat>Geen lopende bingo. Maak er links een aan.</LegeStaat>}
        </Kaart>
      </div>
      <Kaart titel="Geschiedenis" className="mt-6"
        uitleg="Afgelopen bingo's met de winnaar. De bot legt de eindstand vast zodra je een bingo stopt.">
        {afgelopen.length ? (
          <ul className="divide-y divide-paneel-rand/70">
            {afgelopen.map((b) => (
              <li key={b.id}>
                <Link href={`/bingo/${b.id}?tab=kaart`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 hover:text-white">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-white">{b.titel}</span>
                    <span className="text-hulp text-tekst-3">
                      {b.gestart_op ? `${toonTijd(b.gestart_op, "kort")} tot ` : ""}{toonTijd(b.geeindigd_op ?? b.created_at, "kort")}
                    </span>
                  </span>
                  <span className="text-sm text-tekst-2">🏆 {winnaarTekst(b.uitslag)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <LegeStaat>Nog geen afgelopen bingo&apos;s.</LegeStaat>}
      </Kaart>
    </>
  );
}
