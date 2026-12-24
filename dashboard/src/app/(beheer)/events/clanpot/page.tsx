import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { ClanpotBericht, type Voorstel } from "@/components/ClanpotBericht";
import { Badge, Kaart, LegeStaat, Melding, PaginaKop } from "@/components/ui";
import { VerversTerwijl } from "@/components/VerversTerwijl";
import { doneer, haalUitStand, keerUit, keurClanpot, zetStand } from "@/lib/acties-clanpot";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { gp, standBericht, uitkeringBericht } from "@/lib/domein/clanpot";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Clanpot" };

const veld = (label: string, naam: string, hint = "", verplicht = true) => (
  <label className="block min-w-0">
    <span className="label">{label}</span>
    <input name={naam} placeholder={hint} required={verplicht} autoComplete="off" maxLength={naam === "reden" ? 200 : 80} className="veld w-full" />
  </label>
);

/** Wat er in de pot zit, updates posten, uitkeren en de geschiedenis. Naast elkaar, zonder scrollen. */
export default async function ClanpotPagina() {
  await vereisBeheerder();
  const c = await data.clanpot();
  const voorstellen: Voorstel[] = [{ label: "Stand", tekst: standBericht(c.stand) }];
  if (c.teMelden) voorstellen.unshift({ label: "Uitkering", tekst: uitkeringBericht(c.teMelden, c.stand), mutatieId: c.teMelden.id });

  return (
    <>
      <PaginaKop titel="Clanpot" />
      <VerversTerwijl bezig={c.bezig} />
      {!c.kanaal && <Melding soort="waarschuwing">Kies bij Bot &gt; Instellingen &gt; Kanalen het spaarpot-kanaal. Daarna telt de bot de screenshots.</Melding>}
      {c.mislukt && <Melding soort="fout">Het laatste bericht is niet geplaatst: {c.mislukt}</Melding>}

      {c.twijfel.length > 0 && (
        <Kaart titel="Nakijken" uitleg="De bot heeft deze nog niet geteld." className="mb-4">
          <ul className="grid gap-6 lg:grid-cols-2">
            {c.twijfel.map((m) => (
              <li key={m.id} className="flex flex-col gap-3 sm:flex-row">
                {c.screenshots[m.id] && (
                  <a href={c.screenshots[m.id]} target="_blank" rel="noreferrer" className="shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={c.screenshots[m.id]} alt={`Screenshot van ${m.wie ?? "onbekend"}`} className="max-h-40 rounded-lg border border-paneel-rand sm:w-48 sm:object-cover" />
                  </a>
                )}
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold">{m.reden}</p>
                  <p className="text-tekst-3">{toonTijd(m.created_at, "kort")}</p>
                  <ActieFormulier actie={keurClanpot} className="mt-2">
                    <input type="hidden" name="id" value={m.id} />
                    <div className="grid grid-cols-2 gap-2">
                      <input name="bedrag" aria-label="Bedrag" placeholder="Bedrag" defaultValue={m.bedrag ? gp(m.bedrag).replace(" gp", "") : ""} className="veld" />
                      <input name="wie" aria-label="Van wie" placeholder="Van wie" defaultValue={m.wie ?? ""} maxLength={80} className="veld" />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Knop klein naam="besluit" waarde="goed">Tellen als donatie</Knop>
                      <Knop klein naam="besluit" waarde="fout" variant="secundair">Niet tellen</Knop>
                    </div>
                  </ActieFormulier>
                </div>
              </li>
            ))}
          </ul>
        </Kaart>
      )}

      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        <div className="grid min-w-0 gap-4">
          <Kaart titel="In de pot" actie={<Badge soort={c.online ? "goed" : "fout"}>{c.online ? "Bot online" : "Bot offline"}</Badge>}>
            <p className="breed text-4xl tabular-nums text-tekst">{gp(c.stand)}</p>
            <ActieFormulier actie={zetStand} className="mt-4">
              <label className="label" htmlFor="stand">Klopt het niet? Zet de echte stand</label>
              <div className="flex gap-2">
                <input id="stand" name="stand" placeholder="bv. 125M" required autoComplete="off" className="veld min-w-0 flex-1" />
                <Knop variant="secundair">Zetten</Knop>
              </div>
            </ActieFormulier>
          </Kaart>
          <Kaart titel="Update posten">
            <ClanpotBericht voorstellen={voorstellen} kanaal={c.kanaalNaam} />
          </Kaart>
        </div>

        <div className="grid min-w-0 gap-4">
          <Kaart titel="Uitkeren">
            <ActieFormulier actie={keerUit}>
              <div className="grid grid-cols-2 gap-3">
                {veld("Bedrag", "bedrag", "bv. 20M")}
                {veld("Aan wie", "wie", "RSN")}
              </div>
              <div className="mt-3">{veld("Waarvoor", "reden", "bv. winst van de bingo", false)}</div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Knop naam="actie" waarde="vast" variant="secundair">Alleen vastleggen</Knop>
                <Knop naam="actie" waarde="posten" bevestig={{ vraag: "Uitkering vastleggen en posten?", uitleg: `De bot meldt het in ${c.kanaalNaam}, met de nieuwe stand.`, ja: "Vastleggen en posten" }}>Vastleggen en posten</Knop>
              </div>
            </ActieFormulier>
          </Kaart>
          <Kaart titel="Donatie toevoegen" uitleg="Voor donaties zonder screenshot.">
            <ActieFormulier actie={doneer}>
              <div className="grid grid-cols-2 gap-3">
                {veld("Bedrag", "bedrag", "bv. 5M")}
                {veld("Van wie", "wie", "RSN")}
              </div>
              <div className="mt-3"><Knop variant="secundair">Toevoegen</Knop></div>
            </ActieFormulier>
          </Kaart>
        </div>

        <Kaart titel="Geschiedenis" className="md:col-span-2 xl:col-span-1 xl:max-h-[36rem]" lijst>
          {c.geschiedenis.length === 0 && <div className="p-5"><LegeStaat>Nog niets geteld.</LegeStaat></div>}
          <ul className="divide-y divide-paneel-rand">
            {c.geschiedenis.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{m.soort === "correctie" ? "Stand gelijkgezet" : m.wie ?? "Onbekend"}</p>
                  <p className="truncate text-hulp text-tekst-3">
                    {toonTijd(m.created_at, "datum")}
                    {m.soort === "uitkering" && ` · ${m.reden ?? "uitkering"}`}
                    {c.screenshots[m.id] && <> · <a href={c.screenshots[m.id]} target="_blank" rel="noreferrer" className="underline">screenshot</a></>}
                  </p>
                </div>
                <p className={`shrink-0 font-semibold tabular-nums ${m.bedrag < 0 ? "text-fout" : "text-goed"}`}>{m.bedrag > 0 ? "+" : ""}{gp(m.bedrag)}</p>
                <ActieFormulier actie={haalUitStand} stil>
                  <input type="hidden" name="id" value={m.id} />
                  <Knop klein variant="ghost" bevestig={{ vraag: "Deze regel uit de pot halen?", uitleg: `De stand verandert met ${gp(-m.bedrag)}.`, ja: "Weghalen" }}>
                    <span aria-hidden>✕</span><span className="sr-only">Weghalen</span>
                  </Knop>
                </ActieFormulier>
              </li>
            ))}
          </ul>
        </Kaart>
      </div>
    </>
  );
}
