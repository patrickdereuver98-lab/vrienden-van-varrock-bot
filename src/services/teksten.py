"""Bewerkbare standaardteksten (welkom, regels, felicitaties, rank-ups). Puur.

Teksten staan in de tabel `bot_texts` en zijn via het dashboard aan te passen.
Ontbreekt een tekst of is hij leeg, dan gebruikt de bot de standaardversie uit
`src/gedeeld/teksten.json` (gedeeld met het dashboard). Placeholders schrijf je als `{naam}`; onbekende placeholders
blijven letterlijk staan, zodat een typfout nooit een crash geeft.
"""

from __future__ import annotations

import re
import zlib
from dataclasses import dataclass

from src.gedeeld import laad

MAX_LENGTE = 1900  # berichttekst: ruim onder de Discord-limiet van 2000 tekens
MAX_LENGTE_EMBED = 4000  # clanregels staan in een embed (limiet 4096)

_PLACEHOLDER = re.compile(r"\{(\w+)\}")
_VERSIE = re.compile(r"^\s*---\s*$", re.M)


@dataclass(frozen=True)
class TekstDefinitie:
    key: str
    titel: str
    uitleg: str
    placeholders: tuple[str, ...]
    standaard: str
    groep: str = "bericht"  # "bericht" (vaste tekst) of "ai" (opdracht voor Gemini)


DEFINITIES: tuple[TekstDefinitie, ...] = tuple(
    TekstDefinitie(d["key"], d["titel"], d["uitleg"], tuple(d["placeholders"]), d["standaard"],
                   d.get("groep", "bericht"))
    for d in laad("teksten")["teksten"]
)

PER_KEY: dict[str, TekstDefinitie] = {d.key: d for d in DEFINITIES}


def tekst_of_standaard(key: str, opgeslagen: dict[str, str]) -> str:
    """De opgeslagen tekst, of de ingebouwde als die ontbreekt of leeg is."""
    waarde = (opgeslagen.get(key) or "").strip()
    return waarde or PER_KEY[key].standaard


def max_lengte(key: str) -> int:
    return MAX_LENGTE_EMBED if key == "clanregels" else MAX_LENGTE


def vul_in(sjabloon: str, waarden: dict[str, object], limiet: int = MAX_LENGTE) -> str:
    """Vervang `{naam}`-placeholders. Onbekende placeholders blijven staan."""
    def vervang(m: re.Match[str]) -> str:
        naam = m.group(1)
        return str(waarden[naam]) if naam in waarden and waarden[naam] is not None else m.group(0)

    return _PLACEHOLDER.sub(vervang, sjabloon)[:limiet]


def kies_versie(sjabloon: str, sleutel: str) -> str:
    """Staan er meerdere versies in (gescheiden door een regel `---`), kies er dan één.

    Dezelfde sleutel geeft altijd dezelfde versie, zodat een nieuwe poging niets verandert."""
    keuzes = versies(sjabloon)
    return keuzes[zlib.crc32(sleutel.encode()) % len(keuzes)] if keuzes else ""


def versies(sjabloon: str) -> list[str]:
    """Alle versies in een sjabloon, gescheiden door een regel `---`."""
    return [v.strip() for v in _VERSIE.split(sjabloon) if v.strip()]


def onbekende_placeholders(key: str, tekst: str) -> list[str]:
    """Placeholders in `tekst` die de bot voor deze tekst niet kent (voor het dashboard)."""
    bekend = set(PER_KEY[key].placeholders)
    gevonden = dict.fromkeys(_PLACEHOLDER.findall(tekst))
    return [p for p in gevonden if p not in bekend]

