"""Pure parsing van `vrienden vv.xlsx` (Blad1) naar import-records.

Geen database- of Discord-code: het import-script gebruikt deze functies en
schrijft de resultaten weg. Daardoor is de lastige logica (datums, statussen,
uitzonderingen) volledig te testen.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from src.services.osrs import normaliseer_rsn

KOLOMMEN = {
    "discord_naam": "Discord naam",
    "discord_id": "Discord ID",
    "rsn": "Ingame Naam (RSN)",
    "rank": "Huidige Rank",
    "join": "Join Datum",
    "info": "Info",
    "ehb": "EHB",
}
# De koppelstatus staat in een kolom zonder kop (tussen 'Volgende Rank' en 'Info').
KOPPEL_STATUS_WAARDEN = ("✅ Gekoppeld", "⚠️ Koppeling nodig", "❌ Lid verliet server")


@dataclass
class ImportLid:
    rij: int
    discord_naam: str | None
    discord_id: str | None
    rsn: str
    rsn_normalized: str
    current_rank: str
    joined_clan_at: date | None
    status: str                       # 'actief' | 'koppeling_nodig' | 'verlaten'
    skip_auto_rank_until_eligible: bool
    notes: str | None
    ehb: float | None
    datum_waarschuwing: str | None = None


@dataclass
class ImportRapport:
    leden: list[ImportLid] = field(default_factory=list)
    overgeslagen: list[tuple[int, str]] = field(default_factory=list)
    waarschuwingen: list[str] = field(default_factory=list)

    def samenvatting(self) -> dict[str, Any]:
        return {
            "totaal_leden": len(self.leden),
            "per_status": dict(Counter(lid.status for lid in self.leden)),
            "per_rank": dict(sorted(Counter(lid.current_rank for lid in self.leden).items())),
            "join_datum_onbekend": sum(1 for lid in self.leden if lid.joined_clan_at is None),
            "te_hoge_rank": sum(1 for lid in self.leden if lid.skip_auto_rank_until_eligible),
            "met_discord_id": sum(1 for lid in self.leden if lid.discord_id),
            "overgeslagen_rijen": len(self.overgeslagen),
            "waarschuwingen": len(self.waarschuwingen),
        }


def _tekst(waarde: Any) -> str:
    if waarde is None:
        return ""
    if isinstance(waarde, float) and waarde.is_integer():
        return str(int(waarde))
    return str(waarde).replace(" ", " ").strip()


def parse_join_datum(waarde: Any) -> tuple[date | None, str | None]:
    """Parse de wisselende datumformaten uit de sheet.

    Ondersteund: datetime/date-objecten, 'YYYY-MM-DD', 'YYYY-M-D',
    'YY-MM-DD' (bv. '24-11-16' = 16 nov 2024), 'DD-MM-YYYY'.
    Geeft (datum, waarschuwing) terug; 'Onbekend'/leeg -> (None, None).
    Onparseerbaar -> (None, waarschuwing). Crasht nooit.
    """
    if isinstance(waarde, datetime):
        return waarde.date(), None
    if isinstance(waarde, date):
        return waarde, None
    tekst = _tekst(waarde)
    if not tekst or tekst.lower() in ("onbekend", "-", "n.v.t.", "nvt"):
        return None, None

    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", tekst)
    if m:
        j, mnd, d = map(int, m.groups())
        return _veilig(j, mnd, d, tekst)

    m = re.fullmatch(r"(\d{1,2})-(\d{1,2})-(\d{4})", tekst)
    if m:
        d, mnd, j = map(int, m.groups())
        return _veilig(j, mnd, d, tekst)

    m = re.fullmatch(r"(\d{2})-(\d{1,2})-(\d{1,2})", tekst)
    if m:
        jj, mnd, d = map(int, m.groups())
        datum, fout = _veilig(2000 + jj, mnd, d, tekst)
        if datum:
            return datum, f"datum '{tekst}' gelezen als {datum.isoformat()} (JJ-MM-DD); graag controleren"
        return None, fout

    return None, f"onbekend datumformaat '{tekst}'"


def _veilig(j: int, m: int, d: int, origineel: str) -> tuple[date | None, str | None]:
    try:
        return date(j, m, d), None
    except ValueError:
        return None, f"ongeldige datum '{origineel}'"


def bepaal_status(koppel_status: str, discord_id: str | None) -> str:
    if koppel_status.startswith("❌"):
        return "verlaten"
    if koppel_status.startswith("⚠️") or not discord_id:
        return "koppeling_nodig"
    return "actief"


def _schoon_discord_id(waarde: Any) -> str | None:
    tekst = _tekst(waarde)
    return tekst if re.fullmatch(r"\d{15,21}", tekst) else None


def _schoon_discord_naam(waarde: Any) -> str | None:
    tekst = _tekst(waarde)
    return None if not tekst or tekst.lower() in ("onbekend", "lid verliet server") else tekst


def _ehb(waarde: Any) -> float | None:
    tekst = _tekst(waarde).replace(",", ".")
    try:
        return float(tekst) if tekst else None
    except ValueError:
        return None


def _vind_koppelstatus(rij: tuple[Any, ...]) -> str:
    for cel in rij:
        t = _tekst(cel)
        if any(t.startswith(w[:2]) and w.split(" ", 1)[1].lower() in t.lower() for w in KOPPEL_STATUS_WAARDEN):
            return t
    return ""


def parse_rijen(kop: Iterable[Any], rijen: Iterable[tuple[Any, ...]], bekende_ranks: set[str]) -> ImportRapport:
    """Parse Blad1. `kop` is de kopregel, `rijen` de datarijen (vanaf rij 2)."""
    kop_lijst = [_tekst(k) for k in kop]
    index = {}
    for sleutel, naam in KOLOMMEN.items():
        if naam not in kop_lijst:
            raise ValueError(f"Kolom '{naam}' ontbreekt in de sheet")
        index[sleutel] = kop_lijst.index(naam)

    rapport = ImportRapport()
    gezien_rsn: dict[str, int] = {}
    gezien_discord: dict[str, int] = {}
    ranks_lower = {r.lower(): r for r in bekende_ranks}

    for rijnummer, rij in enumerate(rijen, start=2):
        rij = tuple(rij) + (None,) * max(0, len(kop_lijst) - len(rij))
        if all(_tekst(c) == "" for c in rij):
            continue
        rsn = _tekst(rij[index["rsn"]])
        if not rsn:
            rapport.overgeslagen.append((rijnummer, "geen RSN"))
            continue
        norm = normaliseer_rsn(rsn)
        if norm in gezien_rsn:
            rapport.overgeslagen.append((rijnummer, f"dubbele RSN (ook op rij {gezien_rsn[norm]})"))
            continue
        gezien_rsn[norm] = rijnummer

        rank_tekst = _tekst(rij[index["rank"]])
        rank = ranks_lower.get(rank_tekst.lower())
        if rank is None:
            rapport.overgeslagen.append((rijnummer, f"onbekende rank '{rank_tekst}'"))
            continue

        discord_id = _schoon_discord_id(rij[index["discord_id"]])
        if discord_id and discord_id in gezien_discord:
            rapport.waarschuwingen.append(
                f"rij {rijnummer}: Discord-ID {discord_id} staat ook op rij {gezien_discord[discord_id]}; "
                "tweede RSN wordt als ongekoppeld geïmporteerd"
            )
            discord_id = None
        if discord_id:
            gezien_discord[discord_id] = rijnummer

        joined, datum_waarschuwing = parse_join_datum(rij[index["join"]])
        if datum_waarschuwing:
            rapport.waarschuwingen.append(f"rij {rijnummer} ({rsn}): {datum_waarschuwing}")

        info = _tekst(rij[index["info"]])
        koppel = _vind_koppelstatus(rij)
        lid = ImportLid(
            rij=rijnummer,
            discord_naam=_schoon_discord_naam(rij[index["discord_naam"]]),
            discord_id=discord_id,
            rsn=rsn,
            rsn_normalized=norm,
            current_rank=rank,
            joined_clan_at=joined,
            status=bepaal_status(koppel, discord_id),
            skip_auto_rank_until_eligible=info.lower() == "te hoge rank",
            notes=info or None,
            ehb=_ehb(rij[index["ehb"]]),
            datum_waarschuwing=datum_waarschuwing,
        )
        rapport.leden.append(lid)

    return rapport
