"use client";

import { Lock, Search, SlidersHorizontal, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useState, useTransition, type ReactNode } from "react";

import { KolomKeuze, useIndeling } from "@/components/KolomKeuze";
import { BulkLeden } from "@/components/BulkLeden";
import { Keuzelijst } from "@/components/Keuzelijst";
import { NiveauBadge } from "@/components/Niveau";
import { SnelLink } from "@/components/SnelLink";
import { Badge, Kaart, Tabel } from "@/components/ui";
import { FilterPil } from "@/components/Zoekbalk";
import { haalActiviteit } from "@/lib/acties-wom";
import { maakCsv } from "@/lib/domein/csv";
import { KOLOMMEN, verplaats, type KolomId } from "@/lib/domein/kolommen";
import { filterLeden, filterUitParams, FILTER_KEUZES, LEEG_FILTER, STATUS_LABEL, type LedenFilter, type LidRij } from "@/lib/domein/ledenfilter";
import { sorteerOp, volgendeSortering, leesSortering } from "@/lib/domein/sorteren";
import { toonTijd } from "@/lib/domein/tijd";

const STATUS_SOORT: Record<string, "goed" | "neutraal"> = { actief: "goed", koppeling_nodig: "neutraal", verlaten: "neutraal" };
/** Welk zoekveld bij welke kolom hoort; een verborgen kolom filtert niet stiekem door. */
const KOLOM_FILTER: Record<KolomId, keyof LedenFilter> = {
  rsn: "naam", rank: "rank", volgende: "volgende", discord: "dnaam", niveau: "niveau", dagen: "dagen", join: "join", status: "stand",
};

/** Kolom → sorteersleutel. Diensttijd en join-datum zijn dezelfde volgorde, andersom. */
const SORTEER_KOLOM: Record<string, { sleutel: keyof LidRij; eerstAflopend?: boolean }> = {
  RSN: { sleutel: "rsn" }, Niveau: { sleutel: "niveauVolgorde", eerstAflopend: true }, Rank: { sleutel: "rankVolgorde", eerstAflopend: true },
  "Join-datum": { sleutel: "join" }, Dagen: { sleutel: "dagen", eerstAflopend: true }, "Volgende rank": { sleutel: "volgendeDatum" },
};
const PER_KEER = 25;
const NIVEAUS = ["beginner", "midgame", "endgame"];

/** De ledenlijst filtert in de browser: elke toetsaanslag werkt meteen op de tabel. De URL loopt mee, zodat je kunt delen. */
export function LedenTabel({ rijen, ranks, begin, sortBegin, gekozenId, vandaag, xpBekend, xpVers }: {
  rijen: LidRij[]; ranks: string[]; begin: LedenFilter; sortBegin?: string;
  /** Lid met een open ledenkaart. */
  gekozenId?: string; vandaag: string;
  /** Is de XP van de laatste 30 dagen al eens opgehaald? */
  xpBekend: boolean; xpVers: boolean;
}) {
  const [filter, setFilter] = useState(begin);
  const [sort, setSort] = useState(sortBegin);
  const [toon, setToon] = useState(PER_KEER);
  /** Op een telefoon zitten alle filters achter één knop. */
  const [open, setOpen] = useState(false);
  // null = niet aan het selecteren.
  const [keuze, setKeuze] = useState<Set<string> | null>(null);
  const wissel = (id: string) => setKeuze((k) => {
    const n = new Set(k);
    if (!n.delete(id)) n.add(id);
    return n;
  });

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
  // Pas na een korte pauze in de URL: zo hoeft typen niet op de router te wachten.
  const [teSchrijven, onthoudStaat] = useState<{ f: LedenFilter; s: string | undefined }>();
  const onthoud = (f: LedenFilter, s: string | undefined) => onthoudStaat({ f, s });
  useEffect(() => {
    if (!teSchrijven) return;
    const wacht = window.setTimeout(() => {
      if (window.location.pathname !== "/leden") return;
      const p = parameters(teSchrijven.f, teSchrijven.s);
      setOnderweg((w) => [...w, p.toString()].slice(-50));
      // Een open ledenkaart blijft in de URL, anders sluit hij bij het opslaan.
      const lid = new URLSearchParams(window.location.search).get("lid");
      if (lid) p.set("lid", lid);
      const qs = p.toString();
      window.history.replaceState(null, "", qs ? `/leden?${qs}` : "/leden");
    }, 200);
    return () => window.clearTimeout(wacht);
  }, [teSchrijven]);
  const zet = (wijziging: Partial<LedenFilter>) => {
    const nieuw = { ...filter, ...wijziging };
    setFilter(nieuw);
    setToon(PER_KEER);
    onthoud(nieuw, sort);
  };

  // Het invoerveld reageert meteen; de tabel volgt zodra de browser tijd heeft.
  const traag = useDeferredValue(filter);
  const gefilterd = filterLeden(rijen, traag, vandaag);
  // Zoek je iemand die vertrokken is, dan zeg dat in plaats van "niet gevonden".
  const vertrokkenOok = filter.q && !filter.status ? filterLeden(rijen, { ...filter, status: "vertrokken" }, vandaag).length : 0;
  const onbekend = filter.aandacht === "stil" ? filterLeden(rijen, { ...filter, aandacht: "" }, vandaag).filter((r) => r.xp30 == null).length : 0;
  const sortering = leesSortering(sort, Object.values(SORTEER_KOLOM).map((k) => k.sleutel), { sleutel: "rsn", aflopend: false });
  const gesorteerd = sorteerOp(gefilterd, (r) => r[sortering.sleutel as keyof LidRij] as string | number | null, sortering.aflopend);
  const ietsActief = Object.values(filter).some(Boolean);
  const smal = !!gekozenId;
  // Status is alleen nuttig als je op status filtert; in de gewone lijst is bijna iedereen actief.
  const metStatus = !!filter.status;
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

  const router = useRouter();
  const [haalt, startHalen] = useTransition();
  const [xpFout, setXpFout] = useState<string>();
  const haalOp = () => startHalen(async () => {
    setXpFout((await haalActiviteit()).fout);
    router.refresh();
  });
  const download = () => {
    const csv = maakCsv(["RSN", "Rank", "Niveau", "Join-datum", "Dagen", "Volgende rank", "Op", "Discord"],
      gesorteerd.map((r) => [r.rsn, r.rank, r.niveau, r.join, r.dagen, r.volgendeRank, r.volgendeDatum, r.discord]));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `leden-${vandaag}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const [indeling, bewaarIndeling] = useIndeling();
  // Naast een open ledenkaart is er weinig ruimte; op status filteren zet de statuskolom erbij.
  const kolommen: KolomId[] = smal ? ["rsn", "rank", "niveau", "dagen"]
    : indeling.volgorde.filter((k) => !indeling.verborgen.includes(k) || (k === "status" && metStatus));
  const koppen = kolommen.map((k) => KOLOMMEN[k]);
  const idVan = (kop: string) => kolommen.find((k) => KOLOMMEN[k] === kop);

  // Elk veld is typbaar; `keuzes` verschijnen als suggesties.
  const veld = (id: KolomId, plek: string, label: string, hint: string, keuzes?: string[]) => {
    const naam = KOLOM_FILTER[id];
    const lijst = keuzes && `keuzes-${plek}-${naam}`;
    return (
      <>
        <input type="search" value={filter[naam]} onChange={(e) => zet({ [naam]: e.target.value })} aria-label={label} placeholder={hint}
          autoComplete="off" list={lijst} className={`veld !min-h-9 !py-1 text-hulp max-sm:!min-h-11 max-sm:!w-full max-sm:!text-base ${id === "dagen" ? "w-20" : "w-full min-w-24"} [table.tabel-vast_&]:!w-full [table.tabel-vast_&]:!min-w-0`} />
        {keuzes && <datalist id={lijst}>{keuzes.map((k) => <option key={k} value={k} />)}</datalist>}
      </>
    );
  };
  const VELDEN: Record<KolomId, (plek: string) => ReactNode> = {
    rsn: (plek) => veld("rsn", plek, "Zoek op RSN", "Zoek…"),
    rank: (plek) => veld("rank", plek, "Zoek op rank", "Alle", ranks),
    volgende: (plek) => veld("volgende", plek, "Zoek op volgende rank (of typ nu)", "Alle", ["nu", ...ranks]),
    discord: (plek) => veld("discord", plek, "Zoek op Discord-naam", "Zoek…"),
    niveau: (plek) => veld("niveau", plek, "Zoek op niveau", "Alle", NIVEAUS),
    dagen: (plek) => veld("dagen", plek, "Filter op dagen in de clan (bijvoorbeeld >100 of <30)", ">100"),
    join: (plek) => veld("join", plek, "Zoek op join-datum (dd-mm-jjjj)", "2026"),
    status: (plek) => veld("status", plek, "Zoek op status", "Alle", Object.values(STATUS_LABEL)),
  };
  const CELLEN: Record<KolomId, (r: LidRij) => ReactNode> = {
    rsn: (r) => (
      <div className="flex items-start gap-3">
        {keuze && (
          <input type="checkbox" checked={keuze.has(r.id)} onChange={() => wissel(r.id)} aria-label={`${r.rsn ?? "lid"} aanvinken`}
            className="mt-0.5 size-4 shrink-0 accent-merk" />
        )}
        <div className="min-w-0">
        <SnelLink href={kaartHref(r.id)} scroll={false} prefetch={false} className="font-medium text-merk hover:underline">{r.rsn ?? "?"}</SnelLink>
        {r.oudeNamen[0] && <div className="text-hulp text-tekst-3">was {r.oudeNamen[0]}</div>}
        <div className="text-hulp text-tekst-3 sm:hidden">
          {[r.dagen != null && `${r.dagen} dagen`, r.volgendeRank && (r.volgendeDatum! <= vandaag
            ? `${r.volgendeRank} nu` : `${r.volgendeRank} op ${toonTijd(`${r.volgendeDatum}T12:00:00Z`, "datum")}`), r.discord]
            .filter(Boolean).join(" · ")}
        </div>
        </div>
      </div>
    ),
    rank: (r) => (
      <>
        {r.rank ?? "—"}{r.vast && <Lock role="img" aria-label="vastgezet" className="ml-1.5 inline size-3.5 text-tekst-3" />}
        {r.teHoog && <span className="ml-2"><Badge soort="waarschuwing">te hoog</Badge></span>}
      </>
    ),
    volgende: (r) => r.volgendeRank
      ? (r.volgendeDatum! <= vandaag ? `${r.volgendeRank} nu` : `${r.volgendeRank} op ${toonTijd(`${r.volgendeDatum}T12:00:00Z`, "datum")}`) : "—",
    discord: (r) => r.discord ?? "—",
    niveau: (r) => (r.niveau ? <NiveauBadge niveau={r.niveau} eigen={r.niveauEigen} /> : "—"),
    dagen: (r) => r.dagen ?? "—",
    join: (r) => (r.join ? toonTijd(`${r.join}T12:00:00Z`, "datum") : "—"),
    status: (r) => <Badge soort={STATUS_SOORT[r.status]}>{STATUS_LABEL[r.status] ?? r.status}</Badge>,
  };
  const CEL_STIJL: Partial<Record<KolomId, string>> = { volgende: "whitespace-nowrap text-tekst-2", discord: "text-tekst-2", join: "whitespace-nowrap text-tekst-2" };

  // Het zoekveld zelf telt niet: dat zie je al staan.
  const aantalFilters = Object.entries(filter).filter(([k, v]) => k !== "q" && v).length;

  return (
    <>
      {/* De zoekbalk blijft in beeld. Staan op een telefoon de filters open, dan niet: die vullen het hele scherm. */}
      <div className={`${open ? "sm:sticky" : "sticky"} top-(--kophoogte) z-20 -mx-2 mb-2 space-y-3 bg-achtergrond px-2 py-2`}>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex gap-2 sm:contents">
          <div className="relative min-w-0 flex-1 sm:w-80 sm:flex-none">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-tekst-3" />
            <input type="search" value={filter.q} onChange={(e) => zet({ q: e.target.value })} aria-label="Zoeken" autoComplete="off"
              enterKeyHint="search" placeholder="Zoek op naam of Discord" className="veld pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden" />
            {filter.q && (
              <button type="button" onClick={() => zet({ q: "" })} aria-label="Zoekveld leegmaken"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-tekst-3 hover:text-tekst"><X aria-hidden className="size-4" /></button>
            )}
          </div>
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="knop-secundair sm:hidden">
            <SlidersHorizontal aria-hidden className="size-4" />Filters{aantalFilters > 0 && ` (${aantalFilters})`}
          </button>
          </div>
          <div className={`${open ? "flex" : "hidden"} flex-col gap-3 rounded-xl border border-paneel-rand bg-paneel p-3 sm:contents`}>
          <div className="flex flex-wrap gap-2">
            {FILTER_KEUZES.map((k) => (
              // Op een groot scherm staat de rankkeuze onder de kolomkop.
              <span key={k.naam} className={k.naam === "rank" ? "hidden" : "contents"}><FilterPil key={k.naam} label={k.label} leeg={k.naam === "status" ? k.leeg : undefined}
                opties={k.naam === "rank" ? ranks.map((r) => ({ waarde: r, label: r })) : k.opties}
                waarde={filter[k.naam]} onKies={(v) => zet({ [k.naam]: v })} /></span>
            ))}
          </div>
          {/* Alleen als het paneel openstaat: op een computer bestaan deze velden niet dubbel. */}
          {open && (
            <div className="grid grid-cols-2 gap-3 sm:hidden">
              {(["rank", "volgende", "niveau", "dagen", "discord", "join"] as const).map((k) => (
                <div key={k}>
                  <span className="label" aria-hidden>{KOLOMMEN[k]}</span>
                  {VELDEN[k]("tel")}
                </div>
              ))}
              <label className="col-span-2">
                <span className="label">Sorteren op</span>
                <Keuzelijst value={`${sortering.aflopend ? "-" : ""}${sortering.sleutel}`} className="veld !text-base"
                  onChange={(e) => { setSort(e.target.value); onthoud(filter, e.target.value); }}>
                  <option value="rsn">Naam (A tot Z)</option>
                  <option value="-rankVolgorde">Rank (hoogste eerst)</option>
                  <option value="rankVolgorde">Rank (laagste eerst)</option>
                  <option value="-dagen">Dagen (langst in de clan)</option>
                  <option value="dagen">Dagen (nieuwste eerst)</option>
                  <option value="volgendeDatum">Volgende rank (eerst aan de beurt)</option>
                </Keuzelijst>
              </label>
            </div>
          )}
          <button type="button" onClick={() => setOpen(false)} className="knop-primair sm:hidden">Toon {gefilterd.length} {gefilterd.length === 1 ? "lid" : "leden"}</button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm text-tekst-2" aria-live="polite">
          <span><span className="font-medium text-tekst">{gefilterd.length}</span> {gefilterd.length === 1 ? "lid" : "leden"}</span>
          {ietsActief && <button type="button" onClick={() => zet(LEEG_FILTER)} className="text-merk hover:underline">Filters wissen</button>}
          {gefilterd.length > 0 && (
            <button type="button" onClick={() => setKeuze(keuze ? null : new Set())} aria-pressed={!!keuze} className="ml-auto text-tekst-2 hover:text-merk hover:underline">
              {keuze ? "Selecteren stoppen" : "Meerdere aanpassen"}
            </button>
          )}
          {!smal && (
            <span className={gefilterd.length > 0 ? undefined : "ml-auto"}>
              <KolomKeuze indeling={indeling} onKies={(i, weg) => {
                bewaarIndeling(i);
                if (weg) zet({ [KOLOM_FILTER[weg]]: "" });
              }} />
            </span>
          )}
          {gefilterd.length > 0 && <button type="button" onClick={download} className="max-sm:hidden  text-tekst-2 hover:text-merk hover:underline">Lijst downloaden</button>}
          {filter.aandacht === "stil" && (
            <span className="flex w-full flex-wrap items-center gap-3 text-hulp text-tekst-3">
              {xpBekend && onbekend > 0 && <span className="w-full">{onbekend} {onbekend === 1 ? "lid heeft" : "leden hebben"} geen cijfers bij Wise Old Man en {onbekend === 1 ? "staat" : "staan"} niet in deze lijst.</span>}
              {xpBekend ? `Volgens Wise Old Man${xpVers ? "" : ", cijfers van meer dan 6 uur oud"}. Wie daar niet is bijgewerkt, kan hier ten onrechte staan.` : "Haal eerst de XP van de laatste 30 dagen op bij Wise Old Man."}
              <button type="button" onClick={haalOp} disabled={haalt} className="knop-secundair">{haalt ? "Bezig…" : xpBekend ? "Opnieuw ophalen" : "Activiteit ophalen"}</button>
              {xpFout && <span role="alert" className="text-let-op">{xpFout}</span>}
            </span>
          )}
          {vertrokkenOok > 0 && (
            <button type="button" onClick={() => zet({ status: "vertrokken" })} className="text-merk hover:underline">
              {vertrokkenOok} vertrokken {vertrokkenOok === 1 ? "lid past" : "leden passen"} ook
            </button>
          )}
        </div>
      </div>

      {keuze && (
        <BulkLeden ids={gefilterd.filter((r) => keuze.has(r.id)).map((r) => r.id)} totaal={gefilterd.length}
          onAlles={() => setKeuze(new Set(gefilterd.map((r) => r.id)))} onGeen={() => setKeuze(new Set())} />
      )}

      <Kaart>
        <Tabel compact koppen={koppen} leeg={!gesorteerd.length} leegTekst={ietsActief ? "Geen leden gevonden. Pas je zoekopdracht of filters aan."
          : "Nog geen leden. De bot vult deze lijst bij de sync met Wise Old Man."}
          sorteer={kolomSortering} filters={kolommen.map((k) => VELDEN[k]("kop"))}
          indeling={smal ? undefined : {
            // Is er iets versteld, dan krijgt een later aangezette kolom een gewone breedte.
            breedtes: Object.fromEntries(kolommen.map((k) => [KOLOMMEN[k],
              indeling.breedtes[k] ?? (Object.keys(indeling.breedtes).length ? 150 : undefined)])),
            onBreedtes: (b) => bewaarIndeling({ ...indeling, breedtes: { ...indeling.breedtes,
              ...Object.fromEntries(Object.entries(b).map(([kop, px]) => [idVan(kop), px])) } }),
            onVerplaats: (van, naar) => {
              const [a, b] = [idVan(van), idVan(naar)];
              if (a && b) bewaarIndeling({ ...indeling, volgorde: verplaats(indeling.volgorde, a, b) });
            },
          }}>
          {gesorteerd.slice(0, toon).map((r) => (
            <tr key={r.id} className={r.id === gekozenId ? "bg-goud-zacht" : undefined}>
              {kolommen.map((k) => (
                <td key={k} className={k === "dagen" ? "max-sm:!hidden" : k === "rsn" && keuze ? "sm:whitespace-nowrap" : CEL_STIJL[k]}>{CELLEN[k](r)}</td>
              ))}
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
