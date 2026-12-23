"""Bouwt de gegevens voor een Discord Scheduled Event (zonder discord.py).

De cog vertaalt `GeplandEventSpec` naar een echte `guild.create_scheduled_event`
aanroep. Zo blijft de tekst/naamgeving testbaar.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from src.services.event_engine import EventInfo, eenheid, lokale_tijd_tekst, met_soort
from src.services.osrs import metric_label, wiki_url

MAX_NAAM = 100
MAX_OMSCHRIJVING = 1000


@dataclass(frozen=True)
class GeplandEventSpec:
    naam: str
    omschrijving: str
    start: datetime
    eind: datetime
    locatie: str


def bouw_spec(event: EventInfo, tz_naam: str = "Europe/Amsterdam") -> GeplandEventSpec:
    doel = metric_label(event.metric)
    if event.type == "BOTW":
        uitleg = f"Boss of the Week: wie haalt de meeste kills op {doel}?"
        locatie = f"Gielinor — {doel}"
    elif event.type == "LOS":
        wat = "kills op" if eenheid(event.type, event.metric) == "kc" else "XP in"
        uitleg = f"Wie haalt de meeste {wat} {doel}?" if event.metric else f"Clanevent: {event.title}"
        locatie = f"Gielinor — {doel}" if event.metric else "Gielinor"
    else:
        uitleg = f"Skill of the Week: wie pakt de meeste XP in {doel}?"
        locatie = f"Gielinor — {doel}"
    tijden = (
        f"{uitleg}\n\n"
        f"Start: {lokale_tijd_tekst(event.starts_at, tz_naam)}\n"
        f"Einde: {lokale_tijd_tekst(event.ends_at, tz_naam)}"
    )
    omschrijving = tijden if not event.metric else (
        f"{tijden}\n\n"
        "De stand wordt bijgehouden via Wise Old Man. Zorg dat je account daar "
        "geüpdatet is vóór de start, anders telt je voortgang niet mee.\n\n"
        f"OSRS Wiki: {wiki_url(event.metric)}"
    )
    if event.locatie:
        locatie = event.locatie
    naam = met_soort(event.type, event.title)
    return GeplandEventSpec(
        naam=naam[:MAX_NAAM],
        omschrijving=omschrijving[:MAX_OMSCHRIJVING],
        start=event.starts_at,
        eind=event.ends_at,
        locatie=locatie[:100],
    )
