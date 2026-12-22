"use client";

import { Lock, Search, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { NiveauBadge } from "@/components/Niveau";
import { Badge, Kaart, Tabel } from "@/components/ui";
import { filterLeden, filterUitParams, FILTER_KEUZES, type LedenFilter, type LidRij } from "@/lib/domein/ledenfilter";
import { sorteerOp, volgendeSortering, leesSortering } from "@/lib/domein/sorteren";
import { toonTijd } from "@/lib/domein/tijd";

const STATUS: Record<string, { label: string; soort: "goed" | "neutraal" }> = {
  actief: { label: "actief", soort: "goed" },
  koppeling_nodig: { label: "geen Discord", soort: "neutraal" },
  verlaten: { label: "vertrokken", soort: "neutraal" },
};

/** Kolom → sorteersleutel. Diensttijd en join-datum zijn dezelfde volgorde, andersom. */
const SORTEER_KOLOM: Record<string, { sleutel: keyof LidRij; eerstAflopend?: boolean }> = {
  RSN: { sleutel: "rsn" }, Niveau: { sleutel: "niveauVolgorde", eerstAflopend: true }, Rank: { sleutel: "rankVolgorde", eerstAflopend: true },
  "Join-datum": { sleutel: "join" }, Dagen: { sleutel: "dagen", eerstAflopend: true }, "Volgende rank": { sleutel: "volgendeDatum" },
};
const PER_KEER = 100;

/** De ledenlijst filtert in de browser: elke toetsaanslag werkt meteen op de tabel. De URL loopt mee, zodat je kunt delen. */
export function LedenTabel({ rijen, ranks, begin, sortBegin, gekozenId, vandaag }: {
  rijen: LidRij[]; ranks: string[]; begin: LedenFilter; sortBegin?: string;
  /** Lid met een open ledenkaart. */
  gekozenId?: string; vandaag: string;
}) {
  const [filter, setFilter] = useState(begin);
  const [sort, setSort] = useState(sortBegin);
  const [toon, setToon] = useState(PER_KEER);

  const parameters = (f: LedenFilter, s: string | undefined) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, sort: s })) if (v) p.set(k, v);
    return p;
  };
  // De URL loopt mee. Verandert hij van buitenaf (menulink, terugknop), dan volgt de lijst.
  const zonderLid = (p: URLSearchParams) => { const q = new URLSearchParams(p); q.delete("lid"); return q.toString(); };
  const url = zonderLid(new URLSearchParams(useSearchParams().toString()));
  const [gezien, setGezien] = useState(url);
  const [onderweg, setOnderweg] = useState<string[]>([]);
  if (url !== gezien) {
    setGezien(url);
    const i = onderweg.indexOf(url);
    if (i >= 0) setOnderweg(onderweg.slice(i + 1));
    else {
      const p = Object.fromEntries(new URLSearchParams(url));
      setOnderweg([]);
      setFilter(filterUitParams(p));
      setSort(p.sort);
    }
  }
  const onthoud = (f: LedenFilter, s: string | undefined) => {
    const p = parameters(f, s);
    setOnderweg((w) => [...w, p.toString()].slice(-50));
    // Een open ledenkaart blijft in de URL, anders sluit hij bij het opslaan.
    if (gekozenId) p.set("lid", gekozenId);
    const qs = p.toString();
    window.history.replaceState(null, "", qs ? `/leden?${qs}` : "/leden");
  };
  const zet = (wijziging: Partial<LedenFilter>) => {
    const nieuw = { ...filter, ...wijziging };
    setFilter(nieuw);
    setToon(PER_KEER);
    onthoud(nieuw, sort);
  };

  const gefilterd = filterLeden(rijen, filter, vandaag);
  // Zoek je iemand die vertrokken is, dan zeg dat in plaats van "niet gevonden".
  const vertrokkenOok = filter.q && !filter.status ? filterLeden(rijen, { ...filter, status: "vertrokken" }, vandaag).length : 0;
  const sortering = leesSortering(sort, Object.values(SORTEER_KOLOM).map((k) => k.sleutel), { sleutel: "rsn", aflopend: false });
  const gesorteerd = sorteerOp(gefilterd, (r) => r[sortering.sleutel as keyof LidRij] as string | number | null, sortering.aflopend);
  const ietsActief = Object.values(filter).some(Boolean);
  const smal = !!gekozenId;
  const kaartHref = (id: string) => `/leden?${new URLSearchParams([...parameters(filter, sort), ["lid", id]])}`;
  const kolomSortering = Object.fromEntries(Object.entries(SORTEER_KOLOM).map(([kop, k]) => {
    const volgende = volgendeSortering(sortering, k.sleutel, k.eerstAflopend);
    return [kop, {
      href: `/leden?${parameters(filter, volgende)}${gekozenId ? `&lid=${gekozenId}` : ""}`,
      actief: sortering.sleutel === k.sleutel ? (sortering.aflopend ? "aflopend" as const : "oplopend" as const) : null,
      // Sorteren in de browser; de link blijft voor openen in een nieuw tabblad.
      kies: () => { setSort(volgende); onthoud(filter, volgende); },
    }];
  }));

  return (
    <>
      <div className="mb-4 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative sm:w-80">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-tekst-3" />
            <input type="search" value={filter.q} onChange={(e) => zet({ q: e.target.value })} aria-label="Zoeken" autoComplete="off"
              enterKeyHint="search" placeholder="Zoek op RSN, oude naam of Discord" className="veld pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden" />
            {filter.q && (
              <button type="button" onClick={() => zet({ q: "" })} aria-label="Zoekveld leegmaken"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-tekst-3 hover:text-tekst"><X aria-hidden className="size-4" /></button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            {FILTER_KEUZES.map((k) => {
              const opties = k.naam === "rank" ? ranks.map((r) => ({ waarde: r, label: r })) : k.opties;
              return (
                <select key={k.naam} aria-label={k.label} value={filter[k.naam]} onChange={(e) => zet({ [k.naam]: e.target.value })}
                  className={`veld sm:!w-auto ${filter[k.naam] ? "!border-merk !bg-goud-zacht text-merk" : ""}`}>
                  <option value="">{k.leeg}</option>
                  {opties.map((o) => <option key={o.waarde} value={o.waarde}>{o.label}</option>)}
                </select>
              );
            })}
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-3 text-sm text-tekst-2" aria-live="polite">
          <span><span className="font-medium text-tekst">{gefilterd.length}</span> {gefilterd.length === 1 ? "lid" : "leden"}</span>
          {ietsActief && <button type="button" onClick={() => zet({ q: "", status: "", rank: "", discord: "", aandacht: "" })} className="text-merk hover:underline">Filters wissen</button>}
          {vertrokkenOok > 0 && (
            <button type="button" onClick={() => zet({ status: "vertrokken" })} className="text-merk hover:underline">
              {vertrokkenOok} vertrokken {vertrokkenOok === 1 ? "lid past" : "leden passen"} ook
            </button>
          )}
        </p>
      </div>

      <Kaart>
        <Tabel compact koppen={smal ? ["RSN", "Niveau", "Rank", "Dagen"] : ["RSN", "Niveau", "Rank", "Join-datum", "Dagen", "Volgende rank", "Discord", "Status"]}
          leeg={!gesorteerd.length} leegTekst="Geen leden gevonden. Pas je zoekopdracht of filters aan." sorteer={kolomSortering}>
          {gesorteerd.slice(0, toon).map((r) => (
            <tr key={r.id} className={r.id === gekozenId ? "bg-goud-zacht" : undefined}>
              <td>
                <Link href={kaartHref(r.id)} scroll={false} prefetch={false} className="font-medium text-merk hover:underline">{r.rsn ?? "?"}</Link>
                {r.oudeNamen[0] && <div className="text-hulp text-tekst-3">was {r.oudeNamen[0]}</div>}
              </td>
              <td>{r.niveau ? <NiveauBadge niveau={r.niveau} eigen={r.niveauEigen} /> : "—"}</td>
              <td>{r.rank ?? "—"}{r.vast && <Lock role="img" aria-label="vastgezet" className="ml-1.5 inline size-3.5 text-tekst-3" />}
                {r.teHoog && <span className="ml-2"><Badge soort="waarschuwing">te hoog</Badge></span>}</td>
              {!smal && <td className="whitespace-nowrap">{r.join ? toonTijd(`${r.join}T12:00:00Z`, "datum") : "onbekend"}</td>}
              <td>{r.dagen ?? "—"}</td>
              {!smal && (<>
                <td className="whitespace-nowrap text-tekst-2">
                  {r.volgendeRank ? (r.volgendeDatum! <= vandaag ? `${r.volgendeRank} nu` : `${r.volgendeRank} op ${toonTijd(`${r.volgendeDatum}T12:00:00Z`, "datum")}`) : "—"}
                </td>
                <td className="text-tekst-2">{r.discord ?? "—"}</td>
                <td><Badge soort={STATUS[r.status]?.soort}>{STATUS[r.status]?.label ?? r.status}</Badge></td>
              </>)}
            </tr>
          ))}
        </Tabel>
        {gesorteerd.length > toon && (
          <p className="mt-3 text-center">
            <button type="button" onClick={() => setToon(toon + PER_KEER)} className="knop-secundair">Meer tonen ({toon} van {gesorteerd.length})</button>
          </p>
        )}
      </Kaart>
    </>
  );
}
