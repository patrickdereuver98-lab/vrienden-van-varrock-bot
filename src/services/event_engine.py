"""Logica voor BOTW, SOTW en losse events: tijden, triggers en standen. Puur en deterministisch."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from enum import Enum
from zoneinfo import ZoneInfo

from src.services.osrs import is_boss, is_skill

# LOS = los event met een eigen naam. De metric (boss of skill) is daar optioneel: zonder metric is er
# niets te meten, dus geen live stand en geen uitslag.
EVENT_TYPES = ("BOTW", "SOTW", "LOS")


class EventFout(ValueError):
    """Ongeldige event-invoer; de boodschap is geschikt om aan staff te tonen."""


@dataclass(frozen=True)
class EventInfo:
    id: str
    type: str
    title: str
    metric: str           # leeg bij een los event zonder boss of skill
    starts_at: datetime   # timezone-aware (UTC)
    ends_at: datetime
    status: str = "gepland"
    prijzen: tuple[str, ...] = ()       # prijs per plek: ("10M gp", "5M gp", ...)
    doel: int | None = None             # XP of KC; wie het haalt krijgt de eerste prijs
    doel_winnaars: int | None = None    # hoeveel winnaars bij een doel; leeg = iedereen
    aankondiging: str = ""              # eigen tekst uit het dashboard; leeg = de bot schrijft zelf
    # Eigen teksten voor later: "herinnering_start", "herinnering_einde", "uitslag"; ontbreekt = de bot schrijft.
    teksten: Mapping[str, str] = field(default_factory=dict)
    ping_rol_id: str = ""               # rol die bij de aankondiging gepingd wordt; leeg = geen
    locatie: str = ""                   # waar we verzamelen, bv. "world 444, Callisto"
    meedoen: bool = False               # knop "Ik doe mee" onder de aankondiging


AFGESLOTEN = ("afgelopen", "annuleren", "geannuleerd")


class TriggerSoort(str, Enum):
    """De berichten die een event in Discord plaatst. Meer niet: de tussenstand is één
    live bericht dat steeds wordt bijgewerkt en telt hier dus niet als melding."""
    AANKONDIGING = "aankondiging"
    HERINNERING_START = "herinnering_start"
    HERINNERING_EINDE = "herinnering_einde"
    EINDE = "einde"


@dataclass(frozen=True)
class Trigger:
    soort: TriggerSoort
    dedupe_sleutel: str
    # Herinneringen die deze melding overbodig maakt (een late aankondiging vervangt een
    # herinnering waarvan het moment al is aangebroken). Die gelden daarna als verstuurd.
    dekt: tuple[str, ...] = ()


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


def volgende_week(starts_at: datetime, ends_at: datetime, nu: datetime,
                  tz_naam: str = "Europe/Amsterdam") -> tuple[datetime, datetime]:
    """Zelfde weekdag en kloktijd, minstens een week later en in de toekomst (de bot kan een tijd weg zijn geweest).

    Rekent in lokale tijd: 20:00 blijft 20:00 als de klok verzet wordt.
    """
    tz = ZoneInfo(tz_naam)
    begin = starts_at.astimezone(tz)
    eind = ends_at.astimezone(tz)
    weken = 1
    while (start := (begin + timedelta(weeks=weken)).astimezone(timezone.utc)) <= nu:
        weken += 1
    return start, (eind + timedelta(weeks=weken)).astimezone(timezone.utc)


def valideer_event(type_: str, metric: str, starts_at: datetime, ends_at: datetime, nu: datetime) -> None:
    if type_ not in EVENT_TYPES:
        raise EventFout(f"Onbekend eventtype '{type_}'. Kies BOTW, SOTW of LOS.")
    if type_ == "BOTW" and not is_boss(metric):
        raise EventFout(f"'{metric}' is geen boss die Wise Old Man bijhoudt.")
    if type_ == "SOTW" and not is_skill(metric):
        raise EventFout(f"'{metric}' is geen skill.")
    if type_ == "LOS" and metric and not (is_boss(metric) or is_skill(metric)):
        raise EventFout(f"'{metric}' is geen boss of skill die Wise Old Man bijhoudt.")
    if ends_at <= starts_at:
        raise EventFout("De eindtijd moet na de starttijd liggen.")
    if ends_at <= nu:
        raise EventFout("Dit event zou al voorbij zijn. Kies een eindtijd in de toekomst.")
    # Een uur speling: over de wintertijd heen duren 31 dagen een uur langer.
    if ends_at - starts_at > timedelta(days=31, hours=1):
        raise EventFout("Een event mag maximaal 31 dagen duren.")


# ---------------------------------------------------------------------------
# Triggers
# ---------------------------------------------------------------------------

def sleutel(event_id: str, soort: TriggerSoort, extra: str = "") -> str:
    basis = f"event:{event_id}:{soort.value}"
    return f"{basis}:{extra}" if extra else basis


def bepaal_triggers(
    event: EventInfo,
    nu: datetime,
    al_verstuurd: set[str],
    herinnering_minuten: int = 60,
) -> list[Trigger]:
    """Welke berichten moeten nu (nog) geplaatst worden voor dit event?

    Per event zijn dat er hooguit vier: aankondiging, herinnering voor de start,
    herinnering voor het einde en de uitslag. Elke trigger heeft een unieke
    dedupe-sleutel; wat in `al_verstuurd` zit wordt overgeslagen. Verouderde
    herinneringen (bijv. na downtime) worden niet alsnog verstuurd. Een event zonder
    metric heeft geen stand, dus ook geen eindsprint en geen uitslag.
    """
    if event.status in AFGESLOTEN:
        return []

    venster = timedelta(minutes=herinnering_minuten)
    triggers: list[Trigger] = []

    def nodig(soort: TriggerSoort) -> str | None:
        k = sleutel(event.id, soort)
        return None if k in al_verstuurd else k

    herinneringen = []
    if event.starts_at - venster <= nu < event.starts_at:
        herinneringen.append(TriggerSoort.HERINNERING_START)
    if event.metric and event.ends_at - venster <= nu < event.ends_at:
        herinneringen.append(TriggerSoort.HERINNERING_EINDE)

    # Aankondiging + Discord-agenda-item: zodra het event bestaat (ook als het via het
    # dashboard is aangemaakt), zolang het nog niet voorbij is. Komt de aankondiging pas
    # binnen een herinneringsvenster, dan vervangt ze die herinnering (geen twee berichten).
    aankondiging = nodig(TriggerSoort.AANKONDIGING) if nu < event.ends_at else None
    if aankondiging:
        # Een herinnering die staff zelf schreef gaat altijd de deur uit, ook vlak na de aankondiging.
        gedekt = tuple(k for k in (nodig(s) for s in herinneringen if s.value not in event.teksten) if k)
        return [Trigger(TriggerSoort.AANKONDIGING, aankondiging, gedekt)]

    for soort in herinneringen:
        k = nodig(soort)
        if k:
            triggers.append(Trigger(soort, k))

    if event.metric and nu >= event.ends_at:
        k = nodig(TriggerSoort.EINDE)
        if k:
            triggers.append(Trigger(TriggerSoort.EINDE, k))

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


# ---------------------------------------------------------------------------
# Live top 10 en prijzen
# ---------------------------------------------------------------------------

LIVE_TOP = 10
MAX_PRIJZEN = 50    # zoveel plekken haalt de uitslag op bij Wise Old Man; gelijk aan MAX_PRIJZEN in het dashboard


def live_top(deelnemers: list[Deelnemer]) -> list[StandRegel]:
    """Dynamische top: alleen leden met voortgang, maximaal 10. Twee leden met
    kc geeft een top 2, niemand geeft een lege lijst."""
    return bereken_stand(deelnemers, top=LIVE_TOP).regels


def stand_verversen(laatst: datetime | None, nu: datetime, interval_minuten: int) -> bool:
    """Moet de live stand opnieuw bij Wise Old Man opgehaald worden?"""
    return laatst is None or nu - laatst >= timedelta(minutes=max(15, interval_minuten))


@dataclass(frozen=True)
class PrijsRegel:
    positie: int
    rsn: str
    gained: int
    prijs: str


def schone_prijzen(prijzen: object) -> list[str]:
    """Prijzen uit de database (lijst met teksten per plek). Lege plekken aan het eind vallen weg."""
    if not isinstance(prijzen, list):
        return []
    uit = [str(p).strip()[:60] if p is not None else "" for p in prijzen[:MAX_PRIJZEN]]
    while uit and not uit[-1]:
        uit.pop()
    return uit


def prijzenlijst(regels: list[StandRegel], prijzen: list[str], doel: int | None = None,
                 aantal: int | None = None) -> list[PrijsRegel]:
    """Wie krijgt welke prijs? Prijs n hoort bij positie n; een gedeelde plek
    krijgt allebei de prijs van die plek (1, 2, 2 → de twee tweedes krijgen
    allebei prijs 2, plek 4 krijgt prijs 4)."""
    if doel:  # wie het doel haalt krijgt de eerste prijs; met `aantal` alleen de hoogste scores
        eerste = prijzen[0] if prijzen else ""
        winnaars = [r for r in regels if eerste and r.gained >= doel]
        if aantal:  # een gedeelde laatste plek telt allebei mee
            winnaars = [r for r in winnaars if r.positie <= aantal]
        return [PrijsRegel(r.positie, r.rsn, r.gained, eerste) for r in winnaars]
    uit: list[PrijsRegel] = []
    for r in regels:
        if r.positie <= len(prijzen) and prijzen[r.positie - 1]:
            uit.append(PrijsRegel(r.positie, r.rsn, r.gained, prijzen[r.positie - 1]))
    return uit


_MEDAILLES = {1: "🥇", 2: "🥈", 3: "🥉"}


def eenheid(type_: str, metric: str = "") -> str:
    """SOTW telt XP, BOTW telt kc; bij een los event bepaalt de metric het."""
    return "kc" if type_ == "BOTW" or (type_ == "LOS" and is_boss(metric)) else "XP"


def doel_tekst(type_: str, metric: str, doel: int, regels: list[StandRegel]) -> str:
    """'1.000.000 XP' plus wie het al haalde."""
    gehaald = [r.rsn for r in regels if r.gained >= doel]
    kop = f"**{formatteer_getal(doel)} {eenheid(type_, metric)}**"
    if not gehaald:
        return f"{kop}\nNog niemand heeft het gehaald."
    meer = f" en nog {len(gehaald) - 20}" if len(gehaald) > 20 else ""
    return f"{kop}\n✅ Gehaald: {', '.join(gehaald[:20])}{meer}"


def met_soort(type_: str, titel: str) -> str:
    """'[BOTW] Zulrah-week'; een los event heet precies zoals staff het noemt."""
    return titel if type_ == "LOS" else f"[{type_}] {titel}"


def live_kop(type_: str, titel: str, aantal: int, eind: bool) -> str:
    """'📊 Live top 5 · Zulrah-week' (het getal groeit mee tot 10), na afloop de eindstand."""
    if eind:
        return f"🏆 Eindstand · {titel}"
    if aantal == 0:
        return f"📊 Live stand · {titel}"
    return f"📊 Live top {aantal} · {titel}"


def prijzen_tekst(type_: str, prijzen: list[str], winnaars: list[PrijsRegel] | None = None,
                  metric: str = "") -> str:
    """Prijzen per plek; met `winnaars` de prijzenlijst na afloop (wie krijgt wat)."""
    if winnaars is not None:
        if not winnaars:
            return "Niemand heeft een prijs gewonnen."
        return "\n".join(f"{_MEDAILLES.get(w.positie, f'{w.positie}.')} **{w.rsn}** krijgt {w.prijs} "
                         f"({formatteer_getal(w.gained)} {eenheid(type_, metric)})" for w in winnaars)
    return "\n".join(prijs_regels(prijzen))


def prijs_regels(prijzen: list[str]) -> list[str]:
    """Eén regel per plek; vanaf plek 4 samen op één regel als de prijs gelijk is ("4 t/m 10. 1M gp").
    Houd gelijk met `prijsRegels` in het dashboard."""
    uit: list[str] = []
    i = 0
    while i < len(prijzen):
        eind = i + 1
        while i >= 3 and eind < len(prijzen) and prijzen[eind] == prijzen[i]:
            eind += 1
        if prijzen[i]:
            plek = _MEDAILLES.get(i + 1, f"{i + 1}.") if eind == i + 1 else f"{i + 1} t/m {eind}."
            uit.append(f"{plek} {prijzen[i]}")
        i = eind
    return uit


def in_velden(tekst: str, max_velden: int = 2, max_tekens: int = 1024) -> list[str]:
    """Verdeel een lange lijst over embed-velden, altijd op hele regels. Past het dan nog niet,
    dan eindigt het laatste veld met hoeveel regels er ontbreken."""
    velden: list[str] = [""]
    regels = tekst.split("\n")
    for n, regel in enumerate(regels):
        regel = regel[:max_tekens - 60]
        nieuw = f"{velden[-1]}\n{regel}" if velden[-1] else regel
        laatste = len(velden) == max_velden
        # In het laatste veld blijft ruimte over voor de slotregel.
        if len(nieuw) <= max_tekens - (60 if laatste and n < len(regels) - 1 else 0):
            velden[-1] = nieuw
        elif not laatste:
            velden.append(regel)
        else:
            velden[-1] += f"\n… en nog {len(regels) - n}, zie het dashboard"
            break
    return velden


def wie_wint_bij_doel(aantal: int | None) -> str:
    if not aantal:
        return "iedereen die dit haalt, krijgt de prijs"
    wie = "de hoogste score" if aantal == 1 else f"de {aantal} hoogste scores"
    return f"{wie} boven dit doel {'wint' if aantal == 1 else 'winnen'} de prijs"


def met_ping(inhoud: str, ping_rol: str) -> str:
    """Zet de ping van de gekozen rol boven een bericht, binnen de 2000 tekens van Discord."""
    if not ping_rol.isdigit():
        return inhoud
    return (f"<@&{ping_rol}>" + (f"\n{inhoud}" if inhoud else ""))[:2000]


# ---------------------------------------------------------------------------
# Meedoen
# ---------------------------------------------------------------------------

MEEDOEN_KOP = "🙋 Doen mee"
MAX_VELD = 1024  # grens van Discord voor één embedveld


def deelnemers_veld(namen: list[str]) -> tuple[str, str]:
    """Kop met de telling en de namen eronder. Past het niet, dan "en nog 12"."""
    if not namen:
        return f"{MEEDOEN_KOP} (0)", "Nog niemand. Wie is de eerste?"
    kop = f"{MEEDOEN_KOP} ({len(namen)})"
    tekst = ", ".join(namen)
    zichtbaar = len(namen)
    while len(tekst) > MAX_VELD:
        zichtbaar -= 1
        tekst = f"{', '.join(namen[:zichtbaar])} en nog {len(namen) - zichtbaar}"
    return kop, tekst
