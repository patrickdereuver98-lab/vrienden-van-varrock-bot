"""Hall of fame voor BOTW/SOTW: wie won het vaakst? Puur en deterministisch."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from src.services.event_engine import StandRegel, eenheid, formatteer_getal, lokale_datum, met_soort
from src.services.osrs import metric_label, normaliseer_rsn

PODIUM = 3


@dataclass(frozen=True)
class Winnaar:
    """Eén podiumplaats in een afgelopen event."""
    event_type: str      # BOTW / SOTW / LOS / DROP
    event_titel: str
    metric: str
    geeindigd_op: datetime
    positie: int
    rsn: str
    gained: int


@dataclass(frozen=True)
class HofRegel:
    positie: int
    rsn: str
    winsten: int
    podiums: int


def podium(regels: list[StandRegel]) -> list[StandRegel]:
    """Iedereen met positie 1 t/m 3 (gedeelde plekken tellen allemaal mee)."""
    return [r for r in regels if r.positie <= PODIUM]


def sinds(winnaars: list[Winnaar], vanaf: str | None) -> list[Winnaar]:
    """Alleen events die na `vanaf` (ISO) eindigden; er wordt niets gewist."""
    if not vanaf:
        return winnaars
    grens = datetime.fromisoformat(vanaf.replace("Z", "+00:00"))
    return [w for w in winnaars if w.geeindigd_op >= grens]


def hall_of_fame(winnaars: list[Winnaar], top: int = 10) -> list[HofRegel]:
    """Rangschik spelers op aantal overwinningen, daarna podiumplekken.

    Spelers worden samengevoegd op genormaliseerde RSN; de meest recente
    schrijfwijze wordt getoond. Gelijke scores delen een positie (1, 2, 2, 4).
    """
    tellers: dict[str, list[int]] = {}
    naam: dict[str, tuple[datetime, str]] = {}
    for w in winnaars:
        if w.positie > PODIUM:  # prijswinnaars buiten het podium tellen niet mee
            continue
        if w.event_type in ("DROP", "LOS"):  # alleen BOTW en SOTW tellen mee in de hall of fame
            continue
        sleutel = normaliseer_rsn(w.rsn)
        teller = tellers.setdefault(sleutel, [0, 0])
        teller[1] += 1
        if w.positie == 1:
            teller[0] += 1
        if sleutel not in naam or w.geeindigd_op > naam[sleutel][0]:
            naam[sleutel] = (w.geeindigd_op, w.rsn)

    gesorteerd = sorted(tellers.items(), key=lambda kv: (-kv[1][0], -kv[1][1], naam[kv[0]][1].lower()))
    uit: list[HofRegel] = []
    vorige: tuple[int, int] | None = None
    positie = 0
    for index, (sleutel, (winsten, podiums)) in enumerate(gesorteerd, start=1):
        if (winsten, podiums) != vorige:
            positie = index
            vorige = (winsten, podiums)
        uit.append(HofRegel(positie, naam[sleutel][1], winsten, podiums))
    return uit[:top]


def recente_winnaars(winnaars: list[Winnaar], aantal: int = 5) -> list[Winnaar]:
    """De nummers 1 van de laatste `aantal` events, nieuwste eerst."""
    eersten = sorted((w for w in winnaars if w.positie == 1), key=lambda w: w.geeindigd_op, reverse=True)
    events: list[tuple[datetime, str]] = []
    for w in eersten:
        if (w.geeindigd_op, w.event_titel) not in events:
            events.append((w.geeindigd_op, w.event_titel))
    laatste = set(events[:aantal])
    # Bij een gedeelde eerste plek komen alle winnaars van dat event mee.
    return [w for w in eersten if (w.geeindigd_op, w.event_titel) in laatste]


# ---------------------------------------------------------------------------
# Weergave (deterministisch, gebruikt door /leaderboard)
# ---------------------------------------------------------------------------

_MEDAILLES = {1: "🥇", 2: "🥈", 3: "🥉"}


def hof_tekst(regels: list[HofRegel]) -> str:
    if not regels:
        return "Nog geen afgelopen events."
    uit = []
    for r in regels:
        prefix = _MEDAILLES.get(r.positie, f"{r.positie}.")
        winsten = f"{r.winsten} winst{'en' if r.winsten != 1 else ''}"
        uit.append(f"{prefix} {r.rsn} — {winsten}, {r.podiums}× podium")
    return "\n".join(uit)


def recente_tekst(winnaars: list[Winnaar], tz_naam: str = "Europe/Amsterdam") -> str:
    if not winnaars:
        return "Nog geen winnaars."
    uit = []
    for w in winnaars:
        datum = lokale_datum(w.geeindigd_op, tz_naam)
        telt = "items" if w.event_type == "DROP" else eenheid(w.event_type, w.metric)
        uit.append(f"{met_soort(w.event_type, w.event_titel)} ({metric_label(w.metric)}): **{w.rsn}** met "
                   f"{formatteer_getal(w.gained)} {telt} · {datum:%d-%m-%Y}")
    return "\n".join(uit)
