import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { PrijzenVinklijst } from "@/components/PrijzenVinklijst";
import { Zoekbalk } from "@/components/Zoekbalk";
import { WielUitkeren } from "@/components/WielUitkeren";
import { Kaart, LegeStaat, PaginaKop, Plek, Tabel } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import { resetLeaderboard, zetPrijsUitgekeerd } from "@/lib/acties-events";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { hallOfFame, petJagers } from "@/lib/domein/leaderboard";
import { metricLabel, normaliseerRsn } from "@/lib/domein/osrs";
import { SOORT_OPTIES, doelVan, metSoort, scoreTekst } from "@/lib/domein/events";
import { LEADERBOARD_TABS } from "@/lib/domein/menu";
import { toonTijd } from "@/lib/domein/tijd";
import { bevatAlles, eenVan, getalPast, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Prijzen en leaderboard" };

export default async function WinnaarsPagina({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; plek?: string; soort?: string; tab?: string }> }) {
  await vereisBeheerder();
  const ruw = await searchParams;
  // Oude links met ?soort=BOTW blijven werken.
  const p = { ...ruw, type: ruw.type ?? (ruw.soort && ruw.soort !== "Alles" ? ruw.soort : undefined), soort: undefined };
  const q = zoekUitParams(p, ["type", "plek"]);
  const waarden = Object.fromEntries(Object.entries(p).filter(([k, v]) => v && k !== "tab")) as Record<string, string>;
  const zoek = parseZoek(q, ["type", "doel", "plek"]);
  const f = zoek.filters;
  const [alle, inst, wielwinsten, wielOpen] = await Promise.all([data.winnaars(), data.instellingen(), data.wielWinsten(), data.wielUitkeringen()]);
  const vanaf = typeof inst.leaderboard_vanaf === "string" ? inst.leaderboard_vanaf : "";
  const meetellend = vanaf ? alle.filter((w) => Date.parse(w.geeindigd_op) >= Date.parse(vanaf)) : alle;
  const winnaars = meetellend
    .filter((w) => bevatAlles(zoek.tekst, [w.rsn, w.event_titel, w.metric, doelVan({ type: w.event_type, metric: w.metric })])
      && eenVan(f.type, w.event_type)
      && (!f.doel || f.doel.every((d) => bevatAlles([d], [w.metric, metricLabel(w.metric)])))
      && (!f.plek || f.plek.every((d) => getalPast(d, w.positie))))
    .sort((a, b) => b.geeindigd_op.localeCompare(a.geeindigd_op) || a.positie - b.positie);
  const prijzen = alle.filter((w) => w.prijs)
    .sort((a, b) => Number(a.prijs_uitgekeerd) - Number(b.prijs_uitgekeerd)
      || b.geeindigd_op.localeCompare(a.geeindigd_op) || a.positie - b.positie);
  const openPrijzen = prijzen.filter((w) => !w.prijs_uitgekeerd).length;
  const open = prijzen.filter((w) => !w.prijs_uitgekeerd).map((w) => ({
    sleutel: `${w.event_id}|${normaliseerRsn(w.rsn)}`, rsn: w.rsn, prijs: w.prijs ?? "", event: metSoort(w.event_type, w.event_titel),
    plek: w.positie, datum: toonTijd(w.geeindigd_op, "datum"),
  }));
  const potHouders = open.length ? await data.clanpotHouders() : [];
  const uitgekeerd = prijzen.filter((w) => w.prijs_uitgekeerd);
  const podium = winnaars.filter((w) => w.positie <= 3);
  const jagers = petJagers(wielwinsten, (w) => w.hoofd_rsn ?? w.rsn ?? w.naam ?? "Onbekend")
    .filter((j) => bevatAlles(zoek.tekst, [j.naam, ...j.pets]));
  // Twee tabbladen (in de navigatie onder Events): Prijzen en Leaderboard.
  // Zonder ?tab= naar Prijzen als er iets uit te keren valt, anders naar het leaderboard.
  if (!p.tab && !openPrijzen && !wielOpen.length) {
    redirect(`/winnaars?${new URLSearchParams({ ...waarden, tab: "leaderboard" })}`);
  }
  const tab = p.tab && LEADERBOARD_TABS.includes(p.tab) ? "leaderboard" : "prijzen";

  return (
    <>
      {tab === "prijzen"
        ? <PaginaKop titel="Prijzen" uitleg="Wat je nog moet uitkeren aan de winnaars van je events. Vink af wat je hebt gegeven." />
        : <PaginaKop titel="Leaderboard" uitleg="Wie het vaakst BOTW en SOTW wint, en de top 3 van elk afgelopen event. In Discord: /top." />}
      {tab === "prijzen" && wielOpen.length > 0 && (
        <Kaart titel="Wheel of Pets" uitleg="Nog uit te keren aan winnaars van het wiel." className="mb-6"><WielUitkeren open={wielOpen} /></Kaart>
      )}
      {tab === "prijzen" && (prijzen.length ? (
        <div className="grid gap-6">
          <Kaart titel="Uit te keren"
            uitleg={openPrijzen ? `${openPrijzen} ${openPrijzen === 1 ? "prijs" : "prijzen"} nog uit te keren. Vink aan wat je hebt gegeven.` : "Alle prijzen zijn uitgekeerd."}>
            {open.length ? <PrijzenVinklijst prijzen={open} houders={potHouders} /> : <LegeStaat>Niets meer uit te keren.</LegeStaat>}
          </Kaart>
          {uitgekeerd.length > 0 && (
            <Kaart titel="Historie" uitleg="De laatste 30 prijzen die je hebt uitgekeerd. Per ongeluk afgevinkt? Zet hem terug.">
              <details>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm text-merk sm:min-h-0">Uitgekeerde prijzen tonen</summary>
              <Tabel koppen={["Einde", "Event", "Plek", "RSN", "Prijs", ""]}>
                {uitgekeerd.slice(0, 30).map((w) => (
                  <tr key={`${w.event_id}-${w.rsn}`}>
                    <td className="whitespace-nowrap text-tekst-2">{toonTijd(w.geeindigd_op, "datum")}</td>
                    <td>{metSoort(w.event_type, w.event_titel)}</td>
                    <td><Plek positie={w.positie} /></td>
                    <td className="font-medium">{w.rsn}</td>
                    <td>{w.prijs}</td>
                    <td className="text-right">
                      <ActieFormulier actie={zetPrijsUitgekeerd} stil className="inline-flex items-center gap-2">
                        <input type="hidden" name="event_id" value={w.event_id} />
                        <input type="hidden" name="rsn_normalized" value={normaliseerRsn(w.rsn)} />
                        <Knop variant="secundair" klein naam="uitgekeerd" waarde="nee">Terugzetten</Knop>
                      </ActieFormulier>
                    </td>
                  </tr>
                ))}
              </Tabel>
              </details>
            </Kaart>
          )}
        </div>
      ) : <LegeStaat>Nog geen prijzen. Zet prijzen per plek bij een event; na afloop komen de winnaars hier te staan.</LegeStaat>)}
      {tab === "leaderboard" && (
      <Zoekbalk placeholder="Zoek op RSN, event of boss" waarden={{ ...waarden, tab: "leaderboard" }} aantal={podium.length}
        totaal={meetellend.filter((w) => w.positie <= 3).length} eenheid="podiumplekken" filters={[
          { naam: "type", label: "Soort", opties: SOORT_OPTIES },
          { naam: "plek", label: "Plek", opties: [{ waarde: "1", label: "Alleen winnaars" }, { waarde: "<=3", label: "Top 3" }] },
        ]} />
      )}
      {tab === "leaderboard" && (
        <>
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,22rem)_1fr]">
        <div className="grid gap-6">
        <Kaart titel="Hall of fame">
          <Tabel kort="fame" koppen={["#", "RSN", "Winsten", "Podiums"]} leeg={!winnaars.length}
            leegTekst={vanaf ? "Nog geen winnaars sinds de reset." : "Nog geen winnaars. Na het eerste afgelopen event staat de ranglijst hier."}>
            {hallOfFame(winnaars).map((r) => (
              <tr key={r.rsn}>
                <td><Plek positie={r.positie} /></td>
                <td className="font-medium"><SnelLink href={`/leden?q=${encodeURIComponent(r.rsn)}`} className="raak hover:text-merk hover:underline max-sm:inline-block">{r.rsn}</SnelLink></td>
                <td>{r.winsten}</td><td>{r.podiums}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
        <Kaart titel="Wheel of Pets">
          <Tabel kort="fame" koppen={["#", "RSN", "Aantal", "Pets"]} leeg={!jagers.length} leegTekst="Nog geen pets van het wiel gepakt.">
            {jagers.map((j) => (
              <tr key={j.positie}>
                <td><Plek positie={j.positie} /></td>
                <td className="font-medium">{j.naam}</td><td>{j.aantal}</td><td>{j.pets.join(", ")}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
        </div>
        <Kaart titel="Top 3 per event">
          <Tabel kort="podium" koppen={["Einde", "Event", "Doel", "Plek", "RSN", "Score"]} leeg={!podium.length}
            leegTekst={vanaf ? "Nog geen winnaars sinds de reset." : "Geen winnaars gevonden. Na het eerste afgelopen event staat de top 3 hier."}>
            {podium.map((w, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(w.geeindigd_op, "datum")}</td>
                <td>{metSoort(w.event_type, w.event_titel)}</td>
                <td>{doelVan({ type: w.event_type, metric: w.metric })}</td><td><Plek positie={w.positie} /></td>
                <td className="font-medium">{w.event_type === "BINGO" ? w.rsn /* teamnaam */
                  : <SnelLink href={`/leden?q=${encodeURIComponent(w.rsn)}`} className="raak hover:text-merk hover:underline max-sm:inline-block">{w.rsn}</SnelLink>}</td>
                <td>{scoreTekst(w.event_type, w.metric, w.gained)}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
        </div>
        <ActieFormulier actie={resetLeaderboard} stil className="mt-6 flex flex-wrap items-center gap-3">
          {vanaf && <span className="text-sm text-tekst-2">Telt vanaf {toonTijd(vanaf, "datum")}.</span>}
          {vanaf && <Knop variant="secundair" klein naam="actie" waarde="alles">Alles weer tonen</Knop>}
          <Knop variant="secundair" klein naam="actie" waarde="reset" bevestig={{
            vraag: "Leaderboard resetten?",
            uitleg: "Winsten van vóór nu tellen niet meer mee, hier en in /top. Er wordt niets gewist: met ‘Alles weer tonen’ komt alles terug.",
            ja: "Resetten", nee: "Annuleren",
          }}>Leaderboard resetten</Knop>
        </ActieFormulier>
        </>
      )}
    </>
  );
}
