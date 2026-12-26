import type { Metadata } from "next";

import { DiscordTekst } from "@/components/DiscordTekst";
import { SnelLink } from "@/components/SnelLink";
import { LegeStaat, PaginaKop, Tabbladen } from "@/components/ui";
import { Zoekbalk } from "@/components/Zoekbalk";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { LOG_PERIODES, periodeSinds } from "@/lib/domein/logboek";
import { toonTijd } from "@/lib/domein/tijd";
import { bevatAlles, parseZoek } from "@/lib/domein/zoek";

export const metadata: Metadata = { title: "Verzendlog" };

type Params = { tab?: string; q?: string; aan?: string; periode?: string; id?: string };

export default async function VerzendlogPagina({ searchParams }: { searchParams: Promise<Params> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const dms = p.tab === "dms";
  const [alles, mislukt] = await Promise.all([
    data.verzendlog(dms ? "dm" : "kanaal"), dms ? data.mislukteDms() : Promise.resolve([]),
  ]);
  const rsns = await data.rsnPerDiscord([...new Set(alles.flatMap((b) => b.ontvanger_id ?? []))]);
  const aan = (b: data.Verzonden) => dms
    ? rsns.get(b.ontvanger_id ?? "") ?? b.ontvanger_naam ?? "onbekend"
    : `#${b.kanaal_naam ?? "onbekend"}`;

  const sinds = periodeSinds(p.periode);
  const zoek = parseZoek(p.q, []);
  const regels = alles.filter((b) => (!p.aan || aan(b) === p.aan) && (!sinds || Date.parse(b.created_at) >= Date.parse(sinds))
    && bevatAlles(zoek.tekst, [b.tekst, aan(b), b.ontvanger_naam]));
  const gekozen = regels.find((b) => String(b.id) === p.id);
  const getoond = gekozen ?? regels[0];

  const waarden = Object.fromEntries(Object.entries({ tab: dms ? "dms" : "", q: p.q, aan: p.aan, periode: p.periode })
    .filter(([, v]) => v)) as Record<string, string>;
  const link = (id: number) => `/berichten/verzendlog?${new URLSearchParams({ ...waarden, id: String(id) })}`;

  return (
    <>
      <PaginaKop titel="Verzendlog" uitleg="Alles wat de bot plaatste en als DM stuurde. Na 90 dagen verdwijnt het uit dit log." />
      <div className="eenscherm flex flex-col">
      {/* Op een laptop naast elkaar: zo blijft er meer hoogte over voor de lijst. */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:gap-6 lg:[&>nav]:mb-4 lg:[&>nav_a]:min-h-10">
      <Tabbladen basis="/berichten/verzendlog" actief={dms ? "dms" : "kanalen"}
        tabs={[{ sleutel: "kanalen", label: "In kanalen" }, { sleutel: "dms", label: "DM's" }]} />
      <div className="min-w-0 flex-1">
      <Zoekbalk key={dms ? "dms" : "kanalen"} placeholder={dms ? "Zoek op naam of tekst" : "Zoek op kanaal of tekst"}
        waarden={waarden} aantal={regels.length} totaal={alles.length} eenheid={`${dms ? "DM's" : "berichten"}${alles.length === 1000 ? " (alleen de nieuwste 1000)" : ""}`} filters={[
          { naam: "aan", label: dms ? "Aan" : "Kanaal",
            opties: [...new Set(alles.map(aan))].sort((a, b) => a.localeCompare(b, "nl")).map((n) => ({ waarde: n, label: n })) },
          { naam: "periode", label: "Periode", opties: Object.entries(LOG_PERIODES).map(([k, v]) => ({ waarde: k, label: v.label })) },
        ]} />
      </div>
      </div>

      {mislukt.length > 0 && (
        <details className="mb-4 rounded-lg bg-paneel px-5 py-3 text-sm shadow-vlak">
          <summary className="cursor-pointer font-medium text-tekst">Niet aangekomen ({mislukt.length})</summary>
          <ul className="relative mt-2 max-h-40 space-y-1 overflow-y-auto text-tekst-2">
            {mislukt.map((r) => <li key={r.id}><span className="text-tekst-3">{toonTijd(r.created_at, "kort")}</span> {r.bericht}</li>)}
          </ul>
        </details>
      )}

      {!regels.length ? (
        <LegeStaat>{alles.length ? "Niets gevonden. Pas je zoekopdracht aan."
          : dms ? "Nog geen DM's. Zodra de bot er een stuurt, staat hij hier."
            : "Nog geen berichten. Zodra de bot iets plaatst, staat het hier."}</LegeStaat>
      ) : (
        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[minmax(0,1fr)]">
          <ul className="relative order-2 divide-y divide-paneel-rand/60 overflow-y-auto rounded-xl bg-paneel shadow-vlak max-lg:max-h-[60dvh] lg:order-1">
            {regels.map((b) => (
              <li key={b.id}>
                <SnelLink href={link(b.id)} scroll={false} aria-current={b.id === getoond.id ? "true" : undefined}
                  className={`block px-4 py-2.5 transition-colors hover:bg-tekst/5 ${b.id === getoond.id ? "bg-goud-zacht" : ""}`}>
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="truncate font-medium text-tekst">{aan(b)}</span>
                    <span className="shrink-0 text-hulp text-tekst-3">{toonTijd(b.created_at, "kort")}</span>
                  </span>
                  <span className="block truncate text-sm text-tekst-2">{b.tekst.replace(/\*\*/g, "").split("\n")[0] || "(alleen knoppen)"}</span>
                </SnelLink>
              </li>
            ))}
          </ul>
          {/* Op een telefoon staat het bericht boven de lijst, en pas als je er een aantikt. */}
          <section aria-label="Gekozen bericht"
            className={`relative order-1 overflow-y-auto rounded-xl bg-paneel p-5 shadow-vlak lg:order-2 ${gekozen ? "" : "max-lg:hidden"}`}>
            <h2 className="font-semibold text-tekst">{dms ? `DM aan ${aan(getoond)}` : `In ${aan(getoond)}`}</h2>
            <p className="mb-3 text-hulp text-tekst-3">
              {toonTijd(getoond.created_at, "seconden")}
              {getoond.bewerkt_op && ` · bijgewerkt ${toonTijd(getoond.bewerkt_op, "kort")}`}
            </p>
            <DiscordTekst tekst={getoond.tekst || "(alleen knoppen)"} />
          </section>
        </div>
      )}
      </div>
    </>
  );
}
