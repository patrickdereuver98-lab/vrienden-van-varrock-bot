"""Tijd-gebaseerde rank-logica. Puur en deterministisch, zonder Discord-imports.

Uitgangspunten:
- Alleen ranks die deel uitmaken van de automatische ladder (`is_auto`) en geen
  eindpunt zijn, kunnen automatisch omhoog.
- Er wordt nooit automatisch gedowngraded.
- Speciale/eind-ranks (Templar, Nurse, Captain, ...) worden nooit aangeraakt.
- `skip_auto_rank_until_eligible` ("Te hoge rank"): geen actie tot de diensttijd
  de huidige rank voorbij is; daarna vervalt de vlag en gaat het normaal verder.
- `manual_override`: staff heeft de rank vastgezet, de bot doet niets.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from enum import Enum


@dataclass(frozen=True)
class RankTier:
    name: str
    sort_order: int
    min_days: int | None
    is_auto: bool
    is_endpoint: bool
    discord_role_id: str | None = None


@dataclass(frozen=True)
class LidRankInvoer:
    member_id: str
    current_rank: str | None
    joined_clan_at: date | None
    status: str = "actief"
    manual_override: bool = False
    skip_auto_rank_until_eligible: bool = False


class RankActie(str, Enum):
    PROMOVEREN = "promoveren"
    GEEN = "geen"
    VLAG_OPHEFFEN = "vlag_opheffen"  # 'Te hoge rank' is ingehaald, maar nog geen promotie


@dataclass(frozen=True)
class RankBesluit:
    member_id: str
    actie: RankActie
    van_rank: str | None
    naar_rank: str | None
    dagen_in_clan: int | None
    reden: str
    vlag_opheffen: bool = False


def dagen_in_clan(joined: date | None, vandaag: date) -> int | None:
    if joined is None:
        return None
    return max(0, (vandaag - joined).days)


def verdiende_rank(dagen: int, tiers: list[RankTier]) -> RankTier | None:
    """Hoogste automatische rank waar iemand met `dagen` diensttijd recht op heeft."""
    kandidaten = [t for t in tiers if t.is_auto and t.min_days is not None and t.min_days <= dagen]
    if not kandidaten:
        return None
    return max(kandidaten, key=lambda t: t.sort_order)


def volgende_rank(huidige: str | None, tiers: list[RankTier]) -> tuple[RankTier | None, int | None]:
    """Volgende automatische rank na `huidige` en het benodigde aantal dagen."""
    per_naam = {t.name: t for t in tiers}
    huidig = per_naam.get(huidige or "")
    if huidig is None or not huidig.is_auto or huidig.is_endpoint:
        return None, None
    hoger = sorted(
        (t for t in tiers if t.is_auto and t.sort_order > huidig.sort_order and t.min_days is not None),
        key=lambda t: t.sort_order,
    )
    if not hoger:
        return None, None
    return hoger[0], hoger[0].min_days


def beoordeel_lid(lid: LidRankInvoer, tiers: list[RankTier], vandaag: date) -> RankBesluit:
    """Bepaal of een lid automatisch een rank omhoog moet."""
    per_naam = {t.name: t for t in tiers}
    dagen = dagen_in_clan(lid.joined_clan_at, vandaag)

    def geen(reden: str) -> RankBesluit:
        return RankBesluit(lid.member_id, RankActie.GEEN, lid.current_rank, None, dagen, reden)

    if lid.status == "verlaten":
        return geen("lid heeft de clan verlaten")
    if lid.manual_override:
        return geen("rank handmatig vastgezet door staff")
    if dagen is None:
        return geen("join-datum onbekend")

    huidig = per_naam.get(lid.current_rank or "")
    if huidig is None:
        return geen(f"onbekende rank '{lid.current_rank}'")
    if huidig.is_endpoint or not huidig.is_auto:
        return geen(f"'{huidig.name}' is een eind- of speciale rank")

    doel = verdiende_rank(dagen, tiers)
    if doel is None or doel.sort_order <= huidig.sort_order:
        if lid.skip_auto_rank_until_eligible and doel is not None and doel.sort_order == huidig.sort_order:
            # Diensttijd heeft de (te hoge) rank precies ingehaald: vlag mag weg.
            return RankBesluit(
                lid.member_id, RankActie.VLAG_OPHEFFEN, huidig.name, None, dagen,
                "diensttijd past nu bij de huidige rank", vlag_opheffen=True,
            )
        if doel is not None and doel.sort_order < huidig.sort_order:
            return geen("rank is hoger dan diensttijd; nooit automatisch downgraden")
        return geen("nog niet genoeg dagen voor de volgende rank")

    return RankBesluit(
        lid.member_id, RankActie.PROMOVEREN, huidig.name, doel.name, dagen,
        f"{dagen} dagen in de clan (nodig voor {doel.name}: {doel.min_days})",
        vlag_opheffen=lid.skip_auto_rank_until_eligible,
    )


def rank_up_dedupe_sleutel(member_id: str, naar_rank: str) -> str:
    return f"rank_up:{member_id}:{naar_rank}"


def volgende_rankup(lid: LidRankInvoer, tiers: list[RankTier]) -> tuple[RankTier, date] | None:
    """Volgende automatische rank van een lid en de datum waarop die verdiend is.

    Geeft None voor leden die de bot niet automatisch promoveert (vertrokken,
    handmatig vastgezet, onbekende join-datum, eind- of speciale rank, top van de ladder).
    """
    if lid.status == "verlaten" or lid.manual_override or lid.joined_clan_at is None:
        return None
    volgende, dagen = volgende_rank(lid.current_rank, tiers)
    if volgende is None or dagen is None:
        return None
    return volgende, lid.joined_clan_at + timedelta(days=dagen)
