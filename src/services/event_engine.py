"""BOTW/SOTW-logica: tijden, triggers en standen. Puur en deterministisch."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from enum import Enum
from zoneinfo import ZoneInfo

from src.services.osrs import is_boss, is_skill

EVENT_TYPES = ("BOTW", "SOTW")


class EventFout(ValueError):
    """Ongeldige event-invoer; de boodschap is geschikt om aan staff te tonen."""


@dataclass(frozen=True)
class EventInfo:
    id: str
    type: str
    title: str
    metric: str
    starts_at: datetime   # timezone-aware (UTC)
    ends_at: datetime
    status: str = "gepland"


AFGESLOTEN = ("afgelopen", "annuleren", "geannuleerd")


class TriggerSoort(str, Enum):
    AANKONDIGING = "aankondiging"
    HERINNERING_START = "herinnering_start"
    START = "start"
    DAGELIJKSE_UPDATE = "dagelijkse_update"
    HERINNERING_EINDE = "herinnering_einde"
    EINDE = "einde"


@dataclass(frozen=True)
class Trigger:
    soort: TriggerSoort
    dedupe_sleutel: str


@dataclass(frozen=True)
class Deelnemer:
    rsn: str
    gained: int


@dataclass(frozen=True)
class StandRegel:
    positie: int
    rsn: str
    gained: int


@dataclass
class Stand:
    regels: list[StandRegel] = field(default_factory=list)
    winnaars: list[StandRegel] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Invoer & validatie
# ---------------------------------------------------------------------------

_DATUM_PATRONEN = (
    "%Y-%m-%d %H:%M",
    "%d-%m-%Y %H:%M",
    "%d/%m/%Y %H:%M",
    "%Y-%m-%dT%H:%M",
)


def parse_lokale_tijd(tekst: str, tz_naam: str = "Europe/Amsterdam") -> datetime:
    """Parse een door staff ingevoerde tijd in lokale tijd en geef UTC terug."""
    schoon = re.sub(r"\s+", " ", (tekst or "").strip())
    for patroon in _DATUM_PATRONEN:
        try:
            lokaal = datetime.strptime(schoon, patroon)
        except ValueError:
            continue
        return lokaal.replace(tzinfo=ZoneInfo(tz_naam)).astimezone(timezone.utc)
    raise EventFout(
        f"Ik snap de tijd '{tekst}' niet. Gebruik bijvoorbeeld `2026-12-20 20:00` of `20-12-2026 20:00`."
    )


def valideer_event(type_: str, metric: str, starts_at: datetime, ends_at: datetime, nu: datetime) -> None:
    if type_ not in EVENT_TYPES:
        raise EventFout(f"Onbekend eventtype '{type_}'. Kies BOTW of SOTW.")
    if type_ == "BOTW" and not is_boss(metric):
        raise EventFout(f"'{metric}' is geen boss die Wise Old Man bijhoudt.")
    if type_ == "SOTW" and not is_skill(metric):
        raise EventFout(f"'{metric}' is geen skill.")
    if ends_at <= starts_at:
        raise EventFout("De eindtijd moet na de starttijd liggen.")
    if ends_at <= nu:
        raise EventFout("Dit event zou al voorbij zijn. Kies een eindtijd in de toekomst.")
    if ends_at - starts_at > timedelta(days=31):
        raise EventFout("Een event mag maximaal 31 dagen duren.")


# ---------------------------------------------------------------------------
# Triggers
# ---------------------------------------------------------------------------

def parse_uur_minuut(tekst: str) -> time:
    m = re.fullmatch(r"\s*(\d{1,2})[:.](\d{2})\s*", tekst or "")
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        raise EventFout(f"Ongeldige tijd '{tekst}'. Gebruik UU:MM, bijvoorbeeld 10:00.")
    return time(int(m.group(1)), int(m.group(2)))


def sleutel(event_id: str, soort: TriggerSoort, extra: str = "") -> str:
    basis = f"event:{event_id}:{soort.value}"
    return f"{basis}:{extra}" if extra else basis


def bepaal_triggers(
    event: EventInfo,
    nu: datetime,
    al_verstuurd: set[str],
    herinnering_minuten: int = 60,
    dagelijkse_tijd: time = time(10, 0),
    tz_naam: str = "Europe/Amsterdam",
) -> list[Trigger]:
    """Welke meldingen moeten nu (nog) verstuurd worden voor dit event?

    Elke trigger heeft een unieke dedupe-sleutel; wat in `al_verstuurd` zit
    wordt overgeslagen. Verouderde herinneringen (bijv. na downtime) worden
    niet alsnog verstuurd als het moment al voorbij is.
    """
    if event.status in AFGESLOTEN:
        return []

    tz = ZoneInfo(tz_naam)
    venster = timedelta(minutes=herinnering_minuten)
    triggers: list[Trigger] = []

    def voeg_toe(soort: TriggerSoort, extra: str = "") -> None:
        k = sleutel(event.id, soort, extra)
        if k not in al_verstuurd:
            triggers.append(Trigger(soort, k))

    # Aankondiging + Discord-agenda-item: zodra het event bestaat (ook als het
    # via het dashboard is aangemaakt), zolang het nog niet voorbij is.
    if nu < event.ends_at:
        voeg_toe(TriggerSoort.AANKONDIGING)

    # 1 uur (instelbaar) voor start
    if event.starts_at - venster <= nu < event.starts_at:
        voeg_toe(TriggerSoort.HERINNERING_START)

    # Start
    if event.starts_at <= nu < event.ends_at:
        voeg_toe(TriggerSoort.START)

    # Dagelijkse tussenstand: na de dagelijkse tijd, niet op de startdag vóór
    # er iets te melden valt, en niet binnen het laatste-uur-venster.
    if event.starts_at <= nu < event.ends_at - venster:
        lokaal_nu = nu.astimezone(tz)
        update_moment = datetime.combine(lokaal_nu.date(), dagelijkse_tijd, tzinfo=tz)
        if lokaal_nu >= update_moment and update_moment.astimezone(timezone.utc) > event.starts_at:
            voeg_toe(TriggerSoort.DAGELIJKSE_UPDATE, lokaal_nu.date().isoformat())

    # Laatste uur
    if event.ends_at - venster <= nu < event.ends_at:
        voeg_toe(TriggerSoort.HERINNERING_EINDE)

    # Einde
    if nu >= event.ends_at:
        voeg_toe(TriggerSoort.EINDE)

    return triggers


def nieuwe_status(event: EventInfo, nu: datetime) -> str:
    if event.status in AFGESLOTEN:
        return event.status
    if nu >= event.ends_at:
        return "afgelopen"
    if nu >= event.starts_at:
        return "actief"
    return "gepland"


# ---------------------------------------------------------------------------
# Standen
# ---------------------------------------------------------------------------

def bereken_stand(deelnemers: list[Deelnemer], top: int | None = None) -> Stand:
    """Sorteer op gain (hoog naar laag), gelijke scores delen een positie
    (1, 2, 2, 4). Alleen deelnemers met gain > 0 tellen mee. Bij gelijke
    stand bovenaan zijn er meerdere winnaars."""
    geldig = [d for d in deelnemers if d.gained > 0]
    geldig.sort(key=lambda d: (-d.gained, d.rsn.lower()))
    regels: list[StandRegel] = []
    vorige_gain: int | None = None
    positie = 0
    for index, d in enumerate(geldig, start=1):
        if d.gained != vorige_gain:
            positie = index
            vorige_gain = d.gained
        regels.append(StandRegel(positie, d.rsn, d.gained))
    winnaars = [r for r in regels if r.positie == 1]
    if top is not None:
        regels = regels[:top]
    return Stand(regels=regels, winnaars=winnaars)


def formatteer_getal(n: int) -> str:
    """1234567 -> '1.234.567' (Nederlandse notatie)."""
    return f"{n:,}".replace(",", ".")


def lokale_tijd_tekst(moment: datetime, tz_naam: str = "Europe/Amsterdam") -> str:
    dagen = ("maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag")
    maanden = ("januari", "februari", "maart", "april", "mei", "juni", "juli",
               "augustus", "september", "oktober", "november", "december")
    lokaal = moment.astimezone(ZoneInfo(tz_naam))
    return f"{dagen[lokaal.weekday()]} {lokaal.day} {maanden[lokaal.month - 1]} om {lokaal:%H:%M}"


def lokale_datum(moment: datetime, tz_naam: str = "Europe/Amsterdam") -> date:
    return moment.astimezone(ZoneInfo(tz_naam)).date()
