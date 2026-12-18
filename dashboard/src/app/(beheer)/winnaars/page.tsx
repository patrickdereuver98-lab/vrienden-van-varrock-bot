import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Zoekbalk } from "@/components/Zoekbalk";
import { Badge, Kaart, LegeStaat, PaginaKop, Plek, Tabbladen, Tabel, type Tab } from "@/components/ui";
import { zetPrijsUitgekeerd } from "@/lib/acties-events";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { hallOfFame } from "@/lib/domein/leaderboard";
import { formatteerGetal, metricLabel, normaliseerRsn } from "@/lib/domein/osrs";
import { eenheid } from "@/lib/domein/events";
import { toonTijd } from "@/lib/domein/tijd";
import { bevatAlles, eenVan, getalPast, parseZoek, zoekUitParams } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Winnaars" };

export default async function WinnaarsPagina({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; plek?: string; soort?: string; tab?: string }> }) {
  await vereisBeheerder();
  const ruw = await searchParams;
  // Oude links met ?soort=BOTW blijven werken.
  const p = { ...ruw, type: ruw.type ?? (ruw.soort && ruw.soort !== "Alles" ? ruw.soort : undefined), soort: undefined };
  const q = zoekUitParams(p, ["type", "plek"]);
  const waarden = Object.fromEntries(Object.entries(p).filter(([k, v]) => v && k !== "tab")) as Record<string, string>;
  const zoek = parseZoek(q, ["type", "doel", "plek"]);
  const f = zoek.filters;
  const alle = await data.winnaars();
  const winnaars = alle
    .filter((w) => bevatAlles(zoek.tekst, [w.rsn, w.event_titel, w.metric, metricLabel(w.metric)])
      && eenVan(f.type, w.event_type)
      && (!f.doel || f.doel.every((d) => bevatAlles([d], [w.metric, metricLabel(w.metric)])))
      && (!f.plek || f.plek.every((d) => getalPast(d, w.positie))))
    .sort((a, b) => b.geeindigd_op.localeCompare(a.geeindigd_op) || a.positie - b.positie);
  const prijzen = alle.filter((w) => w.prijs)
    .sort((a, b) => Number(a.prijs_uitgekeerd) - Number(b.prijs_uitgekeerd)
      || b.geeindigd_op.localeCompare(a.geeindigd_op) || a.positie - b.positie);
  const openPrijzen = prijzen.filter((w) => !w.prijs_uitgekeerd).length;
  const podium = winnaars.filter((w) => w.positie <= 3);
  const tabs: Tab[] = [
    { sleutel: "prijzen", label: "Uit te keren", teller: openPrijzen },
    { sleutel: "geschiedenis", label: "Geschiedenis" },
    { sleutel: "hall", label: "Hall of fame" },
  ];
  const standaard = openPrijzen ? "prijzen" : "geschiedenis";
  const tab = tabs.some((t) => t.sleutel === p.tab) ? p.tab! : standaard;

  return (
    <>
      <PaginaKop titel="Winnaars" uitleg="Hall of fame en de volledige geschiedenis van BOTW en SOTW (top 3 per event). In Discord: /top." />
      <Tabbladen tabs={tabs} actief={tab} basis="/winnaars" standaard={standaard} extra={waarden} label="Onderdelen van winnaars" />
      {tab === "prijzen" && (prijzen.length ? (
        <Kaart titel="Prijzen"
          uitleg={openPrijzen ? `${openPrijzen} prijs${openPrijzen === 1 ? "" : "zen"} nog uit te keren.` : "Alle prijzen zijn uitgekeerd."}>
          <Tabel koppen={["Einde", "Event", "Plek", "RSN", "Score", "Prijs", ""]}>
            {prijzen.slice(0, 60).map((w) => (
              <tr key={`${w.event_id}-${w.rsn}`}>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(w.geeindigd_op, "datum")}</td>
                <td><span className="text-hulp text-tekst-2">[{w.event_type}]</span> {w.event_titel}</td>
                <td><Plek positie={w.positie} /></td>
                <td className="font-medium">{w.rsn}</td>
                <td>{formatteerGetal(w.gained)} {eenheid(w.event_type)}</td>
                <td>{w.prijs}</td>
                <td className="text-right">
                  <ActieFormulier actie={zetPrijsUitgekeerd} stil className="inline-flex items-center gap-2">
                    <input type="hidden" name="event_id" value={w.event_id} />
                    <input type="hidden" name="rsn_normalized" value={normaliseerRsn(w.rsn)} />
                    {w.prijs_uitgekeerd ? (
                      <><Badge soort="goed">uitgekeerd</Badge><Knop variant="secundair" naam="uitgekeerd" waarde="nee">Toch niet uitgekeerd</Knop></>
                    ) : (
                      <Knop naam="uitgekeerd" waarde="ja">Uitgekeerd</Knop>
                    )}
                  </ActieFormulier>
                </td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      ) : <LegeStaat>Nog geen prijzen. Zet prijzen per plek bij een event; na afloop komen de winnaars hier te staan.</LegeStaat>)}
      {tab !== "prijzen" && (
      <Zoekbalk placeholder="Zoek op RSN, event of boss" waarden={waarden} aantal={podium.length}
        totaal={alle.filter((w) => w.positie <= 3).length} eenheid="podiumplekken" filters={[
          { naam: "type", label: "Soort", opties: [{ waarde: "BOTW", label: "Boss of the Week" }, { waarde: "SOTW", label: "Skill of the Week" }] },
          { naam: "plek", label: "Plek", opties: [{ waarde: "1", label: "Alleen winnaars" }, { waarde: "<=3", label: "Top 3" }] },
        ]} />
      )}
      {tab === "geschiedenis" && (
        <Kaart titel="Geschiedenis">
          <Tabel koppen={["Einde", "Event", "Doel", "Plek", "RSN", "Score"]} leeg={!podium.length}
            leegTekst="Geen winnaars gevonden. Na het eerste afgelopen event staat de top 3 hier.">
            {podium.map((w, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(w.geeindigd_op, "datum")}</td>
                <td><span className="text-hulp text-tekst-2">[{w.event_type}]</span> {w.event_titel}</td>
                <td>{metricLabel(w.metric)}</td><td><Plek positie={w.positie} /></td>
                <td className="font-medium">{w.rsn}</td>
                <td>{formatteerGetal(w.gained)} {eenheid(w.event_type)}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      )}
      {tab === "hall" && (
        <Kaart titel="Hall of fame">
          <Tabel koppen={["#", "RSN", "Winsten", "Podiums"]} leeg={!winnaars.length}
            leegTekst="Nog geen winnaars. Na het eerste afgelopen event staat de ranglijst hier.">
            {hallOfFame(winnaars).map((r) => (
              <tr key={r.rsn}>
                <td><Plek positie={r.positie} /></td><td className="font-medium">{r.rsn}</td>
                <td>{r.winsten}</td><td>{r.podiums}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      )}
    </>
  );
}
