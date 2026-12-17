import type { Metadata } from "next";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, PaginaKop, Tabel } from "@/components/ui";
import { werkLidBij } from "@/lib/acties";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { normaliseerRsn } from "@/lib/domein/osrs";
import { volgendeRankup } from "@/lib/domein/ranks";
import { dagenTussen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Leden" };

const STATUS: Record<string, { label: string; soort: "goed" | "waarschuwing" | "neutraal" }> = {
  actief: { label: "actief", soort: "goed" },
  koppeling_nodig: { label: "koppeling nodig", soort: "waarschuwing" },
  verlaten: { label: "vertrokken", soort: "neutraal" },
};

type Zoek = { q?: string; status?: string; bewerk?: string };

export default async function LedenPagina({ searchParams }: { searchParams: Promise<Zoek> }) {
  await vereisBeheerder();
  const { q = "", status = "", bewerk } = await searchParams;
  const [leden, tiers] = await Promise.all([data.leden(), data.rankTiers()]);
  const vandaag = vandaagLokaal();
  const zoek = normaliseerRsn(q);
  const gefilterd = leden
    .filter((l) => (!status || l.status === status)
      && (!zoek || normaliseerRsn(l.rsn).includes(zoek) || (l.discord_name ?? "").toLowerCase().includes(zoek)))
    .sort((a, b) => (a.rsn ?? "").localeCompare(b.rsn ?? "", "nl"));
  const geselecteerd = leden.find((l) => l.id === bewerk);
  const terug = `/leden?${new URLSearchParams({ q, status })}`;

  return (
    <>
      <PaginaKop titel="Leden" uitleg="Zoek leden, zie hun rank en diensttijd, en pas join-datum of rank aan." />

      {geselecteerd && (
        <Kaart titel={`Bewerk ${geselecteerd.rsn ?? "lid"}`} className="mb-6"
          actie={<Link href={terug} className="text-sm text-slate-400 hover:text-white">Sluiten</Link>}>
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
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" name="manual_override" defaultChecked={geselecteerd.manual_override} className="accent-goud" />
              Rank vastzetten (bot past niets meer aan)
            </label>
            <div><Knop>Opslaan</Knop></div>
          </ActieFormulier>
          <p className="mt-3 text-xs text-slate-500">
            Een rankwijziging komt in de rankgeschiedenis. Ken de rank ook in-game toe; de Discord-rol volgt bij de
            volgende rank-check van de bot.
          </p>
        </Kaart>
      )}

      <form className="mb-4 flex flex-wrap gap-3">
        <input name="q" defaultValue={q} placeholder="Zoek op RSN of Discord-naam" className="veld max-w-xs" />
        <select name="status" defaultValue={status} className="veld max-w-48">
          <option value="">Alle statussen</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <button className="rounded-md border border-paneel-rand px-4 py-2 text-sm hover:border-goud">Zoeken</button>
      </form>

      <Kaart titel={`${gefilterd.length} leden`}>
        <Tabel koppen={["RSN", "Rank", "Join-datum", "Dagen", "Volgende rank", "Discord", "Status"]} leeg={!gefilterd.length}>
          {gefilterd.slice(0, 500).map((l) => {
            const volgende = volgendeRankup(l, tiers);
            return (
              <tr key={l.id} className={l.id === bewerk ? "bg-goud/5" : undefined}>
                <td>
                  <Link href={`/leden?${new URLSearchParams({ q, status, bewerk: l.id })}`}
                    className="font-medium text-goud-licht hover:underline">{l.rsn ?? "?"}</Link>
                </td>
                <td>{l.current_rank ?? "—"}{l.manual_override && " 🔒"}</td>
                <td className="whitespace-nowrap">{l.joined_clan_at ? toonTijd(`${l.joined_clan_at}T12:00:00Z`, "datum") : "onbekend"}</td>
                <td>{l.joined_clan_at ? dagenTussen(l.joined_clan_at, vandaag) : "—"}</td>
                <td className="whitespace-nowrap text-slate-400">
                  {volgende ? `${volgende.rank} op ${toonTijd(`${volgende.datum}T12:00:00Z`, "datum")}` : "—"}
                </td>
                <td className="text-slate-400">{l.discord_name ?? (l.discord_id ? "gekoppeld" : "—")}</td>
                <td><Badge soort={STATUS[l.status]?.soort}>{STATUS[l.status]?.label ?? l.status}</Badge></td>
              </tr>
            );
          })}
        </Tabel>
      </Kaart>
    </>
  );
}
