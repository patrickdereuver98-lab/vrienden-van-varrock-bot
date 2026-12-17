"""OSRS-constanten en naamnormalisatie. Geen Discord- of netwerk-afhankelijkheden."""

from __future__ import annotations

import re

# Alle 23 skills zoals Wise Old Man ze als metric gebruikt.
SKILLS: tuple[str, ...] = (
    "attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic",
    "cooking", "woodcutting", "fletching", "fishing", "firemaking", "crafting",
    "smithing", "mining", "herblore", "agility", "thieving", "slayer",
    "farming", "runecrafting", "hunter", "construction",
)

MAX_LEVEL = 99
MAX_TOTAL_LEVEL = MAX_LEVEL * len(SKILLS)  # 2277

# Bosses zoals Wise Old Man ze als metric gebruikt (voor BOTW).
BOSSES: tuple[str, ...] = (
    "abyssal_sire", "alchemical_hydra", "amoxliatl", "araxxor", "artio",
    "barrows_chests", "bryophyta", "callisto", "calvarion", "cerberus",
    "chambers_of_xeric", "chambers_of_xeric_challenge_mode", "chaos_elemental",
    "chaos_fanatic", "commander_zilyana", "corporeal_beast", "crazy_archaeologist",
    "dagannoth_prime", "dagannoth_rex", "dagannoth_supreme", "deranged_archaeologist",
    "doom_of_mokhaiotl", "duke_sucellus", "general_graardor", "giant_mole",
    "grotesque_guardians", "hespori", "kalphite_queen", "king_black_dragon",
    "kraken", "kreearra", "kril_tsutsaroth", "lunar_chests", "mimic", "nex",
    "nightmare", "phosanis_nightmare", "obor", "phantom_muspah", "sarachnis",
    "scorpia", "scurrius", "skotizo", "sol_heredit", "spindel", "tempoross",
    "the_gauntlet", "the_corrupted_gauntlet", "the_hueycoatl", "the_leviathan",
    "the_royal_titans", "the_whisperer", "theatre_of_blood",
    "theatre_of_blood_hard_mode", "thermonuclear_smoke_devil",
    "tombs_of_amascut", "tombs_of_amascut_expert", "tzkal_zuk", "tztok_jad",
    "vardorvis", "venenatis", "vetion", "vorkath", "wintertodt", "yama",
    "zalcano", "zulrah",
)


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
