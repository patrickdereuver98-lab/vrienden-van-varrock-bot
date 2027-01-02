import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { BedragVeld } from "@/components/BedragVeld";
import { ClanpotBericht, type Voorstel } from "@/components/ClanpotBericht";
import { Keuzelijst } from "@/components/Keuzelijst";
import { Badge, Kaart, LegeStaat, Melding, PaginaKop } from "@/components/ui";
import { VerversTerwijl } from "@/components/VerversTerwijl";
import { Wissel } from "@/components/Wissel";
import { doneer, haalUitStand, keerUit, keurClanpot, verdeel, zetStand } from "@/lib/acties-clanpot";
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

/** Drie even hoge kolommen op één scherm: stand en bericht, vastleggen, geschiedenis. */
export default async function ClanpotPagina() {
  await vereisBeheerder();
  const c = await data.clanpot();
  const voorstellen: Voorstel[] = [{ label: "Stand", tekst: standBericht(c.stand, c.donaties), donatieIds: c.donaties.map((d) => d.id) }];
  if (c.teMelden) voorstellen.unshift({ label: "Uitkering", tekst: uitkeringBericht(c.teMelden, c.stand), mutatieId: c.teMelden.id });

  // Kiezen uit de beheerders en wie al een deel heeft.
  const houderKeuze = (label: string, leeg: string) => (
    <div className="min-w-0">
      <span className="label">{label}</span>
      <Keuzelijst name="houder" aria-label={label} defaultValue="" className="veld">
        <option value="">{leeg}</option>
        {c.delen.map((d) => <option key={d.houder} value={d.houder}>{d.label}</option>)}
      </Keuzelijst>
    </div>
  );

  const nakijken = (
    <ul className="divide-y divide-paneel-rand">
      {c.twijfel.map((m) => (
        <li key={m.id} className="py-4 text-sm first:pt-0 last:pb-0">
          <div className="flex items-start gap-3">
            {c.screenshots[m.id] && (
              <a href={c.screenshots[m.id]} target="_blank" rel="noreferrer" className="shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.screenshots[m.id]} alt={`Screenshot van ${m.wie ?? "onbekend"}`} className="size-16 rounded-lg border border-paneel-rand object-cover" />
              </a>
            )}
            <div className="min-w-0">
              <p className="font-semibold">{m.reden}</p>
              <p className="text-tekst-3">{toonTijd(m.created_at, "kort")}</p>
            </div>
          </div>
          <ActieFormulier actie={keurClanpot} className="mt-3">
            <input type="hidden" name="id" value={m.id} />
            <div className="grid grid-cols-2 gap-3">
              <input name="bedrag" aria-label="Bedrag" placeholder="Bedrag" defaultValue={m.bedrag ? gp(m.bedrag).replace(" gp", "") : ""} className="veld" />
              <input name="wie" aria-label="Van wie" placeholder="Van wie" defaultValue={m.wie ?? ""} maxLength={80} className="veld" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Knop naam="besluit" waarde="fout" variant="secundair">Niet tellen</Knop>
              <Knop naam="besluit" waarde="goed">Tellen</Knop>
            </div>
          </ActieFormulier>
        </li>
      ))}
    </ul>
  );

  // Beide formulieren hebben dezelfde opbouw: velden boven, knoppen onderaan op één lijn met "Posten".
  const uitkeren = (
    <ActieFormulier actie={keerUit} leegNaOk className="flex flex-1 flex-col">
      <div className="grid grid-cols-2 gap-3">
        <BedragVeld label="Bedrag" naam="bedrag" hint="bv. 20M" />
        {veld("Aan wie", "wie", "RSN")}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {veld("Waarvoor", "reden", "bv. bingo", false)}
        {houderKeuze("Uit deel van", "Kies…")}
      </div>
      <div className="mt-auto grid grid-cols-2 gap-3 pt-4">
        <Knop naam="actie" waarde="vast" variant="secundair">Alleen opslaan</Knop>
        <Knop naam="actie" waarde="posten" bevestig={{ vraag: "Uitkering vastleggen en posten?", uitleg: `De bot meldt het in ${c.kanaalNaam}, met de nieuwe stand.`, ja: "Vastleggen en posten" }}>Direct posten</Knop>
      </div>
    </ActieFormulier>
  );

  const donatie = (
    <ActieFormulier actie={doneer} leegNaOk className="flex flex-1 flex-col">
      <div className="grid grid-cols-2 gap-3">
        <BedragVeld label="Bedrag" naam="bedrag" hint="bv. 5M" />
        {veld("Van wie", "wie", "RSN")}
      </div>
      <div className="mt-3">{houderKeuze("In deel van", "Nog niet verdeeld")}</div>
      <p className="mt-3 text-hulp text-tekst-3">Voor donaties zonder screenshot.</p>
      <div className="mt-auto grid pt-4"><Knop>Toevoegen</Knop></div>
    </ActieFormulier>
  );

  const deelZetten = (
    <ActieFormulier actie={zetStand} leegNaOk className="flex flex-1 flex-col">
      <div className="grid grid-cols-2 gap-3">
        <label className="block min-w-0">
          <span className="label">Van wie</span>
          <input name="houder" placeholder="bv. Jesse" required list="houders" autoComplete="off" maxLength={40} className="veld" />
        </label>
        <BedragVeld label="Zit er nu in" naam="stand" hint="bv. 323M" />
      </div>
      <datalist id="houders">{c.delen.map((d) => <option key={d.houder} value={d.houder} />)}</datalist>
      <p className="mt-3 text-hulp text-tekst-3">Zet iemands deel van de pot op wat er echt in zit.</p>
      <div className="mt-auto grid pt-4"><Knop>Zetten</Knop></div>
    </ActieFormulier>
  );

  const delen = [
    ...(c.twijfel.length ? [{ label: "Nakijken", teller: c.twijfel.length, inhoud: nakijken }] : []),
    { label: "Uitkeren", inhoud: uitkeren },
    { label: "Donatie", inhoud: donatie },
    { label: "Delen", inhoud: deelZetten },
  ];

  return (
    <>
      <PaginaKop titel="Clanpot" />
      <VerversTerwijl bezig={c.bezig} />
      <div className="eenscherm flex flex-col gap-4">
        {!c.kanaal && <Melding soort="waarschuwing">Kies bij Bot &gt; Instellingen &gt; Kanalen het spaarpot-kanaal. Daarna telt de bot de screenshots.</Melding>}
        {c.mislukt && <Melding soort="fout">Het laatste bericht is niet geplaatst: {c.mislukt}</Melding>}

        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-3 lg:grid-rows-1">
          <Kaart titel="In de pot" actie={<Badge soort={c.online ? "goed" : "fout"}>{c.online ? "Bot online" : "Bot offline"}</Badge>} lijst>
            <div className="p-4">
              <p className="breed text-4xl tabular-nums text-tekst">{gp(c.stand)}</p>
              {c.onverdeeld !== 0 && (
                <ActieFormulier actie={verdeel} className="mt-3 rounded-xl bg-let-op-zacht p-3">
                  <p className="mb-2 text-sm font-semibold text-let-op">{gp(c.onverdeeld)} nog niet verdeeld</p>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <Keuzelijst name="houder" aria-label="Bij wie zit het" defaultValue="" className="veld">
                      <option value="">Bij wie zit het?</option>
                      {c.delen.map((d) => <option key={d.houder} value={d.houder}>{d.label}</option>)}
                    </Keuzelijst>
                    <Knop variant="secundair">Zetten</Knop>
                  </div>
                </ActieFormulier>
              )}
              <table className="mt-3 w-full text-sm tabular-nums">
                <thead className="text-hulp text-tekst-3">
                  <tr>
                    <th scope="col" className="pb-1.5 text-left font-medium">Beheerder</th>
                    <th scope="col" className="w-24 pb-1.5 text-right font-medium">Uitgekeerd</th>
                    <th scope="col" className="w-20 pb-1.5 text-right font-medium">In deel</th>
                  </tr>
                </thead>
                <tbody>
                  {c.delen.map((d) => (
                    <tr key={d.houder} className="border-t border-paneel-rand">
                      <th scope="row" className="max-w-0 truncate py-2 text-left font-medium">{d.label}</th>
                      <td className="py-2 text-right text-tekst-2">{d.uitgekeerd ? gp(d.uitgekeerd) : "-"}</td>
                      <td className="py-2 text-right font-semibold">{d.bedrag ? gp(d.bedrag) : "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!c.delen.length && <LegeStaat>Nog geen beheerders gevonden.</LegeStaat>}
            </div>
          </Kaart>

          <Kaart titel="Vastleggen" lijst>
            {/* De sleutel kiest opnieuw het eerste onderdeel zodra Nakijken verschijnt of verdwijnt. */}
            <Wissel key={delen[0].label} delen={delen} label="Wat wil je doen" />
          </Kaart>

          <div className="flex min-h-0 min-w-0 flex-col gap-4">
            <Kaart titel="Update posten" className="h-64 shrink-0" lijst>
              <ClanpotBericht voorstellen={voorstellen} kanaal={c.kanaalNaam} />
            </Kaart>
            <Kaart titel="Geschiedenis" className="flex-1" lijst>
              {c.geschiedenis.length === 0 && <div className="p-5"><LegeStaat>Nog niets geteld.</LegeStaat></div>}
              <ul className="divide-y divide-paneel-rand">
                {c.geschiedenis.map((m) => (
                  <li key={m.id} className="relative flex items-center gap-3 px-5 py-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{m.soort === "correctie" ? "Deel gezet" : m.wie ?? "Onbekend"}</p>
                      <p className="truncate text-hulp text-tekst-3">
                        {toonTijd(m.created_at, "datum")}{m.houder && ` · ${m.houder}`}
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
        </div>
      </div>
    </>
  );
}
