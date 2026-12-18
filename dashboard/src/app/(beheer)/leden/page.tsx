import { Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, PaginaKop, Tabel } from "@/components/ui";
import { werkLidBij } from "@/lib/acties";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { Zoekbalk } from "@/components/Zoekbalk";
import { bevatAlles, eenVan, getalPast, jaNee, parseZoek, zoekUitParams } from "@/lib/domein/zoek";
import { volgendeRankup } from "@/lib/domein/ranks";
import { dagenTussen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Leden" };

const STATUS: Record<string, { label: string; soort: "goed" | "waarschuwing" | "neutraal" }> = {
  actief: { label: "actief", soort: "goed" },
  koppeling_nodig: { label: "geen Discord", soort: "neutraal" },
  verlaten: { label: "vertrokken", soort: "neutraal" },
};

type Zoek = { q?: string; status?: string; rank?: string; discord?: string; dagen?: string; vast?: string; bewerk?: string };

const SLEUTELS = ["rank", "status", "discord", "dagen", "vast"] as const;
const STATUS_ALIAS: Record<string, string> = {
  koppelen: "koppeling_nodig", koppel: "koppeling_nodig", koppeling: "koppeling_nodig",
  weg: "verlaten", vertrokken: "verlaten",
};

export default async function LedenPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const p = await searchParams;
  const { bewerk } = p;
  const q = zoekUitParams(p, SLEUTELS);
  const [leden, tiers] = await Promise.all([data.leden(), data.rankTiers()]);
  const vandaag = vandaagLokaal();
  const zoek = parseZoek(q, SLEUTELS);
  const f = zoek.filters;
  const discord = f.discord ? jaNee(f.discord[0]) : null;
  const vast = f.vast ? jaNee(f.vast[0]) : null;
  const gefilterd = leden
    .filter((l) => bevatAlles(zoek.tekst, [l.rsn, l.discord_name])
      && eenVan(f.status, l.status, STATUS_ALIAS)
      && eenVan(f.rank, l.current_rank)
      && (discord == null || Boolean(l.discord_id) === discord)
      && (vast == null || Boolean(l.manual_override) === vast)
      && (!f.dagen || f.dagen.every((d) => getalPast(d, l.joined_clan_at ? dagenTussen(l.joined_clan_at, vandaag) : null))))
    .sort((a, b) => (a.rsn ?? "").localeCompare(b.rsn ?? "", "nl"));
  const geselecteerd = leden.find((l) => l.id === bewerk);
  const filterParams = Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== "bewerk" && v)) as Record<string, string>;
  const terug = `/leden?${new URLSearchParams(filterParams)}`;

  return (
    <>
      <PaginaKop titel="Leden" uitleg="Zoek leden, zie hun rank en diensttijd, en pas join-datum of rank aan. &quot;Geen Discord&quot; is gewoon prima: het lid krijgt rank-ups, alleen zonder tag of rol. Zit iemand wel in de Discord, dan koppelt het lid zich met /koppel, of staff met /koppellid." />

      {geselecteerd && (
        <Kaart titel={`Bewerk ${geselecteerd.rsn ?? "lid"}`} className="mb-6"
          actie={<Link href={terug} className="text-sm text-tekst-2 hover:text-white">Sluiten</Link>}>
          <ActieFormulier actie={werkLidBij} className="grid gap-4 sm:grid-cols-4 sm:items-end">
            <input type="hidden" name="id" value={geselecteerd.id} />
            <input type="hidden" name="rsn" value={geselecteerd.rsn ?? ""} />
            <div>
              <label className="label" htmlFor="joined">Join-datum</label>
              <input id="joined" name="joined_clan_at" type="date" defaultValue={geselecteerd.joined_clan_at ?? ""} className="veld" />
            </div>
            <div>
              <label className="label" htmlFor="rank">Rank</label>
              <select id="rank" name="current_rank" defaultValue={geselecteerd.current_rank ?? ""} className="veld">
                {tiers.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm text-tekst">
              <input type="checkbox" name="manual_override" defaultChecked={geselecteerd.manual_override} className="accent-goud" />
              Rank vastzetten (bot past niets meer aan)
            </label>
            <div><Knop>Opslaan</Knop></div>
          </ActieFormulier>
          <p className="mt-3 text-hulp text-tekst-3">
            Een rankwijziging komt in de rankgeschiedenis en de bot zet de Discord-rol binnen een minuut om.
            Ken de rank ook in-game toe.
          </p>
        </Kaart>
      )}

      <Zoekbalk placeholder="Zoek op RSN of Discord-naam" waarden={filterParams} aantal={gefilterd.length}
        totaal={leden.length} eenheid="leden" filters={[
          { naam: "status", label: "Status", opties: Object.entries(STATUS).map(([k, v]) => ({ waarde: k, label: v.label })) },
          { naam: "rank", label: "Rank", opties: tiers.map((t) => ({ waarde: t.name, label: t.name })) },
          { naam: "dagen", label: "Diensttijd", opties: [
            { waarde: "<30", label: "Korter dan 30 dagen" }, { waarde: "30-90", label: "30 tot 90 dagen" },
            { waarde: "91-365", label: "3 maanden tot 1 jaar" }, { waarde: ">365", label: "Langer dan 1 jaar" }] },
          { naam: "discord", label: "Discord", opties: [{ waarde: "ja", label: "Gekoppeld" }, { waarde: "nee", label: "Niet gekoppeld" }] },
          { naam: "vast", label: "Rank vast", opties: [{ waarde: "ja", label: "Vastgezet" }, { waarde: "nee", label: "Automatisch" }] },
        ]} />

      <Kaart>
        <Tabel koppen={["RSN", "Rank", "Join-datum", "Dagen", "Volgende rank", "Discord", "Status"]} leeg={!gefilterd.length}
          leegTekst="Geen leden gevonden. Pas je zoekopdracht of filters aan.">
          {gefilterd.slice(0, 500).map((l) => {
            const volgende = volgendeRankup(l, tiers);
            return (
              <tr key={l.id} className={l.id === bewerk ? "bg-goud/5" : undefined}>
                <td>
                  <Link href={`/leden?${new URLSearchParams({ ...filterParams, bewerk: l.id })}`}
                    className="font-medium text-goud-licht hover:underline">{l.rsn ?? "?"}</Link>
                </td>
                <td>{l.current_rank ?? "—"}{l.manual_override && <Lock role="img" aria-label="vastgezet" className="ml-1.5 inline size-3.5 text-tekst-3" />}</td>
                <td className="whitespace-nowrap">{l.joined_clan_at ? toonTijd(`${l.joined_clan_at}T12:00:00Z`, "datum") : "onbekend"}</td>
                <td>{l.joined_clan_at ? dagenTussen(l.joined_clan_at, vandaag) : "—"}</td>
                <td className="whitespace-nowrap text-tekst-2">
                  {volgende ? `${volgende.rank} op ${toonTijd(`${volgende.datum}T12:00:00Z`, "datum")}` : "—"}
                </td>
                <td className="text-tekst-2">{l.discord_name ?? (l.discord_id ? "gekoppeld" : "—")}</td>
                <td><Badge soort={STATUS[l.status]?.soort}>{STATUS[l.status]?.label ?? l.status}</Badge></td>
              </tr>
            );
          })}
        </Tabel>
      </Kaart>
    </>
  );
}
