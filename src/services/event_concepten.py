"""Automatische SOTW/BOTW-voorstellen (concepten) voor staff. Puur en deterministisch.

De bot stelt per soort één concept voor: welke skill of boss, welke week en
welke prijzen. Staff keurt het goed (dan wordt het een gewoon event), past het
aan of wijst het af (dan volgt een nieuw voorstel). Geen Wise Old Man-calls:
de keuze komt alleen uit de eigen eventgeschiedenis.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from src.gedeeld import laad
from src.services.event_engine import lokale_datum
from src.services.osrs import BOSSES, SKILLS, metric_label

OVERSLAAN: frozenset[str] = frozenset(laad("osrs").get("concept_overslaan", []))

# Zoveel eerdere events/afgewezen voorstellen van dezelfde soort komen niet meteen terug.
NIET_HERHALEN = {"SOTW": 10, "BOTW": 20}
# Verder vooruit dan dit stelt de bot niets voor (staff heeft dan zelf al gepland).
MAX_VOORUIT = timedelta(days=21)



@dataclass(frozen=True)
class ConceptRegels:
    startdag: int = 6            # 0 = maandag ... 6 = zondag
    starttijd: time = time(20, 0)
    duur_dagen: int = 7
    tz_naam: str = "Europe/Amsterdam"


@dataclass(frozen=True)
class Eerder:
    """Een eerder event of voorstel van dezelfde soort."""
    metric: str
    starts_at: datetime
    ends_at: datetime
    bezet: bool        # True = gepland/actief event: de periode is niet vrij
    afgewezen: bool = False


@dataclass(frozen=True)
class Concept:
    type: str
    metric: str
    title: str
    starts_at: datetime
    ends_at: datetime
    prijzen: list[str]
    reden: str


def kandidaten(type_: str) -> list[str]:
    if type_ == "SOTW":
        return list(SKILLS)
    return [b for b in BOSSES if b not in OVERSLAAN]


def volgende_start(vanaf: datetime, regels: ConceptRegels) -> datetime:
    """Eerste startmoment (vaste dag en tijd, Nederlandse tijd) op of na `vanaf`."""
    tz = ZoneInfo(regels.tz_naam)
    lokaal = vanaf.astimezone(tz)
    dag = lokaal.date() + timedelta(days=(regels.startdag - lokaal.weekday()) % 7)
    kandidaat = datetime.combine(dag, regels.starttijd, tzinfo=tz)
    if kandidaat < lokaal:
        kandidaat = datetime.combine(dag + timedelta(days=7), regels.starttijd, tzinfo=tz)
    return kandidaat.astimezone(timezone.utc)


def _eind(start: datetime, regels: ConceptRegels) -> datetime:
    # Lokaal optellen, zodat een week over de zomertijdwissel heen op dezelfde kloktijd eindigt.
    tz = ZoneInfo(regels.tz_naam)
    lokaal = start.astimezone(tz)
    eind = datetime.combine(lokaal.date() + timedelta(days=regels.duur_dagen), lokaal.time(), tzinfo=tz)
    return eind.astimezone(timezone.utc)


def _kies(opties: list[str], type_: str, start: datetime) -> str:
    """Vaste, maar gevarieerde keuze: dezelfde week geeft altijd hetzelfde voorstel."""
    zaad = hashlib.sha256(f"{type_}:{start.date().isoformat()}".encode()).digest()
    return opties[int.from_bytes(zaad[:4], "big") % len(opties)]


def stel_voor(type_: str, eerder: list[Eerder], nu: datetime, prijzen: list[str],
              regels: ConceptRegels | None = None) -> Concept | None:
    """Volgende voorstel voor `type_`, of None als er al ver genoeg vooruit gepland is.

    - Periode: direct na het laatste geplande/lopende event van deze soort, of
      anders de eerstvolgende vaste startdag (minstens een dag na nu, zodat staff
      tijd heeft om te kijken).
    - Doel: geen skill/boss die in de laatste NIET_HERHALEN events of afgewezen
      voorstellen zat; daarbinnen voorrang voor wat het langst geleden is.
    """
    regels = regels or ConceptRegels()
    vroegst = nu + timedelta(days=1)
    bezet_tot = max((e.ends_at for e in eerder if e.bezet), default=None)
    # Loopt er al een event van deze soort, dan sluit het voorstel er naadloos op aan;
    # anders de eerstvolgende vaste startdag.
    start = bezet_tot if bezet_tot and bezet_tot >= vroegst else volgende_start(vroegst, regels)
    if start - nu > MAX_VOORUIT:
        return None

    recent = sorted(eerder, key=lambda e: e.starts_at, reverse=True)
    geblokkeerd = {e.metric for e in recent[:NIET_HERHALEN.get(type_, 10)]}
    alle = kandidaten(type_)
    vrij = [m for m in alle if m not in geblokkeerd]
    if not vrij:
        # Alles is recent gedaan: kies uit wat het langst geleden is.
        laatst = {e.metric: e.starts_at for e in reversed(recent)}
        oudste = min(laatst.get(m, datetime.min.replace(tzinfo=timezone.utc)) for m in alle)
        vrij = [m for m in alle if laatst.get(m, datetime.min.replace(tzinfo=timezone.utc)) == oudste]
    nooit = [m for m in vrij if all(e.metric != m or e.afgewezen for e in eerder)]
    metric = _kies(nooit or vrij, type_, start)

    eerste_keer = all(e.metric != metric or e.afgewezen for e in eerder)
    if eerste_keer:
        reden = f"{metric_label(metric)} was nog nooit {type_}."
    else:
        vorige = max(e.starts_at for e in eerder if e.metric == metric and not e.afgewezen)
        datum = lokale_datum(vorige, regels.tz_naam)
        reden = f"{metric_label(metric)} was voor het laatst {type_} op {datum:%d-%m-%Y}."
    return Concept(type_, metric, f"{metric_label(metric)}-week", start, _eind(start, regels),
                   list(prijzen), reden)


