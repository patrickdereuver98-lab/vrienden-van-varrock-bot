"""Wie mag de ledenomgeving van vriendenvv.nl in? Puur: geen Discord- of netwerk-imports.

Toegang = een rank-rol van de clan in de Discord-server (wens van Patrick, 27-12: alleen clanleden,
dus niet de rol Vrienden). Het dashboard (`/api/leden/*`) leest alleen de uitkomst uit `leden_toegang`.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

from src.services.rank_engine import RankTier


@dataclass(frozen=True)
class ServerLid:
    discord_id: str
    rol_ids: frozenset[int]
    is_bot: bool = False
    pending: bool = False  # de regels (Discords eigen scherm) nog niet geaccepteerd


def toegestane_rollen(tiers: Iterable[RankTier], *uitgesloten: int | None) -> frozenset[int]:
    """De rank-rollen van de clan, zonder de landingsrollen (Vrienden, Akkoord regels)."""
    rollen = {int(t.discord_role_id) for t in tiers if t.discord_role_id and str(t.discord_role_id).isdigit()}
    return frozenset(rollen - {r for r in uitgesloten if r})


def mag_naar_binnen(lid: ServerLid, rollen: frozenset[int], vertrokken: set[str]) -> bool:
    """Bij twijfel niet. Wie volgens de clanlijst vertrokken is, komt er ook met een oude rol niet in."""
    return (not lid.is_bot and not lid.pending and lid.discord_id not in vertrokken
            and bool(lid.rol_ids & rollen))
