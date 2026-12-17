"""OSRS-constanten en naamnormalisatie. Geen Discord- of netwerk-afhankelijkheden."""

from __future__ import annotations

import re

from src.gedeeld import laad

# Alle 23 skills en de bosses zoals Wise Old Man ze als metric gebruikt
# (gedeeld met het dashboard via src/gedeeld/osrs.json).
SKILLS: tuple[str, ...] = tuple(laad("osrs")["skills"])
BOSSES: tuple[str, ...] = tuple(laad("osrs")["bosses"])

MAX_LEVEL = 99
MAX_TOTAL_LEVEL = MAX_LEVEL * len(SKILLS)  # 2277


def normaliseer_rsn(rsn: str | None) -> str:
    """Normaliseer een RSN voor vergelijkingen.

    OSRS behandelt spaties, underscores en koppeltekens in namen als gelijk,
    en namen zijn niet hoofdlettergevoelig. De originele weergavenaam bewaren
    we apart; deze functie is alleen voor matching.
    """
    if not rsn:
        return ""
    naam = str(rsn).replace(" ", " ").strip().lower()
    naam = re.sub(r"[\s_\-]+", " ", naam)
    return naam


def metric_label(metric: str) -> str:
    """Maak van een WOM-metric een leesbare naam, bv. 'tztok_jad' -> 'Tztok Jad'."""
    return metric.replace("_", " ").title()


def is_skill(metric: str) -> bool:
    return metric in SKILLS


def is_boss(metric: str) -> bool:
    return metric in BOSSES


def wom_rol_naar_rank(rol: str | None, bekende_ranks: set[str]) -> str | None:
    """Vertaal een WOM-groepsrol (bv. 'deputy_owner') naar een rank-naam
    uit `rank_tiers` (bv. 'Deputy owner'). Onbekend -> None."""
    if not rol:
        return None
    gezocht = rol.replace("_", " ").strip().lower()
    for rank in bekende_ranks:
        if rank.lower() == gezocht:
            return rank
    return None
