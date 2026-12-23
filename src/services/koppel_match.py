"""Welk Discord-lid hoort bij welke RSN? Suggesties op basis van naam en moment van binnenkomst.

Puur rekenwerk, zonder Discord of database. De bot bewaart de uitkomst in `koppel_voorstellen`;
staff bevestigt altijd zelf (✅ in Discord of een knop in het dashboard), er wordt nooit vanzelf gekoppeld.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, replace
from datetime import date
from difflib import SequenceMatcher

# Vanaf deze score is een match "sterk" (dashboard: in één keer te koppelen). Gelijk aan STERK in domein/koppelen.ts.
STERK = 85
# Twee kandidaten die allebei sterk lijken: dan is het geen van beide zeker.
TWIJFEL = 80
ALLEEN_TIJD = 40
MAX_PER_LID = 3
# Kortere namen zitten te makkelijk toevallig in een andere naam.
MIN_DEEL = 5
MIN_KAAL = 4

_SCHEIDING = re.compile(r"[|/\\()\[\]{},;:•·~&+]|\s-\s|\saka\s", re.IGNORECASE)


@dataclass(frozen=True)
class ClanLid:
    member_id: str
    rsn: str
    joined: date | None = None
    oude_namen: tuple[str, ...] = ()


@dataclass(frozen=True)
class DiscordLid:
    discord_id: str
    naam: str              # gebruikersnaam
    weergavenaam: str      # bijnaam in de server
    sinds: date | None = None
    globale_naam: str = ""


@dataclass(frozen=True)
class Voorstel:
    member_id: str
    discord_id: str
    score: int
    reden: str

    @property
    def sterk(self) -> bool:
        return self.score >= STERK


def kaal(naam: str) -> str:
    """Alleen letters en cijfers, kleine letters: 'Rim_Ridder 69' en 'rimridder69' zijn dan gelijk."""
    return "".join(t for t in naam.casefold() if t.isalnum())


def _vormen(d: DiscordLid) -> frozenset[str]:
    """Alle namen van een Discord-lid, ook de delen van 'Jan | RimRidder69'."""
    uit: set[str] = set()
    for naam in (d.weergavenaam, d.globale_naam, d.naam):
        uit.add(kaal(naam))
        uit.update(kaal(deel) for deel in _SCHEIDING.split(naam))
    return frozenset(v for v in uit if len(v) >= 2)


def _naamscore(rsn: str, vormen: Iterable[str]) -> tuple[int, str]:
    beste = (0, "")
    zonder_cijfers = rsn.rstrip("0123456789")
    for vorm in vormen:
        if vorm == rsn:
            return 90, "zelfde naam"
        kort, lang = sorted((vorm, rsn), key=len)
        if (len(zonder_cijfers) >= MIN_KAAL and vorm.rstrip("0123456789") == zonder_cijfers) or (
                len(kort) >= MIN_DEEL and kort in lang):
            score = 75
        else:
            m = SequenceMatcher(None, rsn, vorm, autojunk=False)
            if len(kort) < MIN_KAAL or m.real_quick_ratio() < 0.75 or m.quick_ratio() < 0.75:
                continue
            gelijkenis = m.ratio()
            score = 70 if gelijkenis >= 0.85 else 55 if gelijkenis >= 0.75 else 0
        if score > beste[0]:
            beste = (score, "naam lijkt erop")
    return beste


def _tijdscore(joined: date | None, sinds: date | None) -> tuple[int, str]:
    if joined is None or sinds is None:
        return 0, ""
    verschil = abs((joined - sinds).days)
    if verschil == 0:
        return 20, "zelfde dag in de clan en in Discord"
    if verschil == 1:
        return 20, "1 dag verschil tussen clan en Discord"
    if verschil <= 7:
        return (10 if verschil <= 3 else 5), f"{verschil} dagen verschil tussen clan en Discord"
    return 0, ""


def _zonder_twijfel(voorstellen: list[Voorstel]) -> list[Voorstel]:
    """Twee sterke matches voor dezelfde RSN of dezelfde persoon: dan is geen van beide zeker."""
    per_lid: dict[str, int] = defaultdict(int)
    per_discord: dict[str, int] = defaultdict(int)
    for v in voorstellen:
        if v.sterk:
            per_lid[v.member_id] += 1
            per_discord[v.discord_id] += 1
    return [replace(v, score=TWIJFEL, reden=f"{v.reden}, maar er zijn meer kandidaten")
            if v.sterk and (per_lid[v.member_id] > 1 or per_discord[v.discord_id] > 1) else v
            for v in voorstellen]


def maak_voorstellen(leden: list[ClanLid], discord: list[DiscordLid],
                     afgewezen: Iterable[tuple[str, str]] = ()) -> list[Voorstel]:
    """Hooguit drie suggesties per clanlid, beste eerst.

    `leden` en `discord` bevatten alleen wie nog niet gekoppeld is. `afgewezen` zijn paren
    (member_id, discord_id) waar staff al nee op zei.
    """
    nee = set(afgewezen)
    vormen = {d.discord_id: _vormen(d) for d in discord}
    uit: list[Voorstel] = []
    met_naam_lid: set[str] = set()
    met_naam_discord: set[str] = set()
    for lid in leden:
        namen = [(kaal(lid.rsn), "")] + [(kaal(o), o) for o in lid.oude_namen]
        for d in discord:
            if (lid.member_id, d.discord_id) in nee:
                continue
            score, reden = 0, ""
            for naam, oud in namen:
                if not naam:
                    continue
                s, r = _naamscore(naam, vormen[d.discord_id])
                if oud and s:
                    s, r = s - 5, f"{r} als oude RSN {oud}"
                if s > score:
                    score, reden = s, r
            if not score:
                continue
            extra, tijd = _tijdscore(lid.joined, d.sinds)
            uit.append(Voorstel(lid.member_id, d.discord_id, min(100, score + extra),
                                f"{reden}, {tijd}" if tijd else reden))
            met_naam_lid.add(lid.member_id)
            met_naam_discord.add(d.discord_id)
    uit = _zonder_twijfel(uit)

    # Geen enkele naam in de buurt: alleen de dag telt, en alleen als die maar één kant op kan.
    rest_leden = [m for m in leden if m.member_id not in met_naam_lid and m.joined]
    rest_discord = [d for d in discord if d.discord_id not in met_naam_discord and d.sinds]

    def dichtbij(m: ClanLid, d: DiscordLid) -> bool:
        return abs((m.joined - d.sinds).days) <= 1  # type: ignore[operator]

    for lid in rest_leden:
        kandidaten = [d for d in rest_discord if dichtbij(lid, d)]
        if len(kandidaten) != 1 or sum(dichtbij(m, kandidaten[0]) for m in rest_leden) != 1:
            continue
        d = kandidaten[0]
        if (lid.member_id, d.discord_id) not in nee:
            uit.append(Voorstel(lid.member_id, d.discord_id, ALLEEN_TIJD,
                                f"naam lijkt er niet op, wel {_tijdscore(lid.joined, d.sinds)[1]}"))

    per_lid: dict[str, list[Voorstel]] = defaultdict(list)
    for v in sorted(uit, key=lambda v: (-v.score, v.discord_id)):
        if len(per_lid[v.member_id]) < MAX_PER_LID:
            per_lid[v.member_id].append(v)
    return [v for rij in per_lid.values() for v in rij]


def kies_voor_melding(voorstellen: list[Voorstel], huidig: str | None) -> Voorstel | None:
    """Welke suggestie in het Discord-bericht staat.

    Een getoonde suggestie blijft staan, anders bevestigt staff misschien iemand anders dan ze lazen.
    Alleen een sterke match mag een zwakkere vervangen. `voorstellen` staat op volgorde, beste eerst.
    """
    beste = voorstellen[0] if voorstellen else None
    nu = next((v for v in voorstellen if v.discord_id == huidig), None)
    if nu is None or (beste is not None and beste.sterk and not nu.sterk):
        return beste
    return nu
