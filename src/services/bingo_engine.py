"""PvM-bingo: puur rekenwerk, zonder Discord of netwerk, zodat alles los te testen is.

Een bingo heeft een vierkante kaart (grootte x grootte) met drops en één of meer teams.
Leden plaatsen een screenshot in het bingokanaal; Gemini leest uit welke drop erop staat
(`bingo_prompt` + `lees_ai_antwoord`), en `beslis` bepaalt deterministisch of het vakje
automatisch wordt afgevinkt, naar staff gaat (twijfel) of wordt afgekeurd.
AI is dus alleen de ogen: of iets telt, beslist deze module (en bij twijfel de staff).
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

STANDAARD_DREMPEL = 0.8
MIN_GROOTTE, MAX_GROOTTE = 3, 7

# Statussen van een inzending (gelijk aan de check in db/schema.sql).
NIEUW, GOEDGEKEURD, TWIJFEL, AFGEKEURD = "nieuw", "goedgekeurd", "twijfel", "afgekeurd"


@dataclass(frozen=True)
class Vakje:
    id: str
    positie: int          # 0 .. grootte²-1, rij voor rij
    naam: str
    aliassen: tuple[str, ...] = ()


@dataclass(frozen=True)
class Team:
    id: str
    naam: str
    rol_id: str | None = None
    leden: tuple[str, ...] = ()   # Discord-ID's


@dataclass(frozen=True)
class AiLezing:
    """Wat Gemini op de screenshot zag. `vakje` is het nummer op de kaart (1-based) of None."""
    vakje: int | None
    item: str
    zekerheid: float
    uitleg: str
    geen_drop: bool = False


@dataclass(frozen=True)
class Beslissing:
    status: str            # goedgekeurd / twijfel / afgekeurd
    vakje_id: str | None
    reden: str


@dataclass(frozen=True)
class Voortgang:
    vakjes: int
    totaal: int
    lijnen: int
    vol: bool

    def tekst(self) -> str:
        lijnen = "1 lijn" if self.lijnen == 1 else f"{self.lijnen} lijnen"
        extra = " · volle kaart!" if self.vol else ""
        return f"{self.vakjes}/{self.totaal} vakjes · {lijnen}{extra}"


# ---------------------------------------------------------------------------
# Tekst vergelijken
# ---------------------------------------------------------------------------

def normaliseer(tekst: str) -> str:
    """'Tanzanite Fang!' → 'tanzanite fang' (kleine letters, alleen letters/cijfers en spaties)."""
    schoon = re.sub(r"[^0-9a-z]+", " ", (tekst or "").lower().replace("'", ""))
    return " ".join(schoon.split())


def _namen(v: Vakje) -> list[str]:
    return [n for n in (normaliseer(x) for x in (v.naam, *v.aliassen)) if n]


def zoek_vakje(item: str, vakjes: Iterable[Vakje]) -> Vakje | None:
    """Vakje waarvan de naam of een alias overeenkomt met `item`.

    Eerst exact, daarna 'zit erin' (minstens 4 tekens, zodat 'bow' niet alles raakt).
    Bij meerdere kandidaten wint de langste naam (specifiekste); bij een gelijkspel geen keus.
    """
    doel = normaliseer(item)
    if not doel:
        return None
    vakjes = list(vakjes)
    exact = [v for v in vakjes if doel in _namen(v)]
    if len(exact) == 1:
        return exact[0]
    if exact:
        return None
    kandidaten: list[tuple[int, Vakje]] = []
    for v in vakjes:
        langste = max((len(n) for n in _namen(v)
                       if len(n) >= 4 and (f" {n} " in f" {doel} " or (len(doel) >= 4 and f" {doel} " in f" {n} "))),
                      default=0)
        if langste:
            kandidaten.append((langste, v))
    if not kandidaten:
        return None
    kandidaten.sort(key=lambda k: -k[0])
    if len(kandidaten) > 1 and kandidaten[0][0] == kandidaten[1][0]:
        return None
    return kandidaten[0][1]


# ---------------------------------------------------------------------------
# Teams
# ---------------------------------------------------------------------------

def kies_team(teams: Iterable[Team], discord_id: str, rol_ids: Iterable[str]) -> Team | None:
    """Team van een lid: eerst op de ledenlijst, dan op Discord-rol. Is er maar één team, dan dat."""
    teams = list(teams)
    for t in teams:
        if discord_id in t.leden:
            return t
    rollen = set(rol_ids)
    op_rol = [t for t in teams if t.rol_id and t.rol_id in rollen]
    if len(op_rol) == 1:
        return op_rol[0]
    if len(teams) == 1:
        return teams[0]
    return None


# ---------------------------------------------------------------------------
# AI: opdracht en antwoord
# ---------------------------------------------------------------------------

def bingo_prompt(vakjes: Iterable[Vakje]) -> str:
    """Opdracht voor Gemini bij een screenshot. Vraagt om strikt JSON."""
    regels = []
    for v in sorted(vakjes, key=lambda v: v.positie):
        alias = f" (ook: {', '.join(v.aliassen)})" if v.aliassen else ""
        regels.append(f"{v.positie + 1}. {v.naam}{alias}")
    lijst = "\n".join(regels)
    return (
        "Je controleert inzendingen voor een Old School RuneScape PvM-bingo.\n"
        "Op de screenshot moet een drop te zien zijn, bijvoorbeeld een chatbericht als "
        "'Valuable drop: ...', 'New item added to your collection log: ...', een loot-scherm "
        "of het item op de grond of in de inventory.\n\n"
        f"Vakjes op de bingokaart:\n{lijst}\n\n"
        "Bepaal welk vakje deze screenshot bewijst. Kies alleen een vakje als het item echt "
        "zichtbaar is; gok niet op basis van de boss of de omgeving. Twijfel je, geef dan een "
        "lage zekerheid.\n"
        "Antwoord uitsluitend met JSON in deze vorm:\n"
        '{"vakje": <nummer of null>, "item": "<naam van het item zoals op de screenshot, of leeg>", '
        '"geen_drop": <true als er geen drop te zien is>, "zekerheid": <0 tot 1>, '
        '"uitleg": "<één korte zin in het Nederlands: wat je ziet>"}'
    )


def lees_ai_antwoord(tekst: str | None) -> AiLezing | None:
    """Zet het JSON-antwoord van Gemini om. Ongeldig of leeg → None (dan beslist de staff)."""
    if not tekst:
        return None
    blok = re.search(r"\{.*\}", tekst, re.S)
    if not blok:
        return None
    try:
        data = json.loads(blok.group(0))
    except (ValueError, TypeError):
        return None
    if not isinstance(data, Mapping):
        return None
    vakje = data.get("vakje")
    if isinstance(vakje, str) and vakje.strip().isdigit():
        vakje = int(vakje.strip())
    if not isinstance(vakje, int) or isinstance(vakje, bool):
        vakje = None
    try:
        zekerheid = float(data.get("zekerheid") or 0)
    except (TypeError, ValueError):
        zekerheid = 0.0
    return AiLezing(
        vakje=vakje,
        item=str(data.get("item") or "")[:120],
        zekerheid=min(1.0, max(0.0, zekerheid)),
        uitleg=str(data.get("uitleg") or "")[:300],
        geen_drop=data.get("geen_drop") is True,
    )


# ---------------------------------------------------------------------------
# Limiet per lid
# ---------------------------------------------------------------------------

def dagstart(nu: datetime, tijdzone: str = "Europe/Amsterdam") -> datetime:
    """Middernacht van vandaag in `tijdzone`, als UTC-tijd (voor het tellen per dag)."""
    lokaal = nu.astimezone(ZoneInfo(tijdzone))
    return lokaal.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)


def limiet_tekst(aantal: int, maximum: int) -> str | None:
    """Melding als een lid vandaag al `maximum` screenshots instuurde, anders None. 0 = geen grens."""
    if maximum <= 0 or aantal < maximum:
        return None
    return (f"Je hebt vandaag al {maximum} screenshots ingestuurd, dat is het maximum per dag. "
            "Morgen kun je weer verder. Is deze echt nodig? Vraag het de staff.")


# ---------------------------------------------------------------------------
# Beslissen
# ---------------------------------------------------------------------------

def beslis(lezing: AiLezing | None, vakjes: Iterable[Vakje], al_af: set[str], *,
           drempel: float = STANDAARD_DREMPEL, automatisch: bool = True) -> Beslissing:
    """Bepaal wat er met een inzending gebeurt.

    Automatisch goedkeuren alleen als álles klopt: Gemini kiest een bestaand vakje, de
    itemnaam die het zag past bij dat vakje (zelf nagerekend), de zekerheid haalt de drempel
    en het vakje was nog niet af. Anders twijfel (staff kijkt) of afgekeurd.
    """
    vakjes = list(vakjes)
    if lezing is None:
        return Beslissing(TWIJFEL, None, "De AI kon de screenshot niet lezen; staff kijkt ernaar.")
    per_nummer = {v.positie + 1: v for v in vakjes}
    gekozen = per_nummer.get(lezing.vakje) if lezing.vakje is not None else None
    op_naam = zoek_vakje(lezing.item, vakjes) if lezing.item else None
    vakje = gekozen or op_naam

    if vakje is None:
        if lezing.geen_drop and lezing.zekerheid >= drempel:
            return Beslissing(AFGEKEURD, None, f"Geen drop van de kaart gevonden. {lezing.uitleg}".strip())
        wat = f"'{lezing.item}'" if lezing.item else "geen bekend item"
        return Beslissing(TWIJFEL, None, f"De AI zag {wat}, maar dat staat niet op de kaart.")
    if vakje.id in al_af:
        return Beslissing(AFGEKEURD, vakje.id, f"{vakje.naam} was al afgevinkt voor dit team.")
    if gekozen is not None and op_naam is not None and gekozen.id != op_naam.id:
        return Beslissing(TWIJFEL, vakje.id,
                          f"De AI koos {gekozen.naam}, maar het item lijkt op {op_naam.naam}.")
    if gekozen is None or op_naam is None:
        return Beslissing(TWIJFEL, vakje.id, f"Waarschijnlijk {vakje.naam}, maar niet zeker genoeg.")
    if lezing.zekerheid < drempel:
        return Beslissing(TWIJFEL, vakje.id,
                          f"Waarschijnlijk {vakje.naam} ({round(lezing.zekerheid * 100)}% zeker).")
    if not automatisch:
        return Beslissing(TWIJFEL, vakje.id, f"{vakje.naam} herkend; staff keurt goed.")
    return Beslissing(GOEDGEKEURD, vakje.id, f"{vakje.naam} herkend.")


# ---------------------------------------------------------------------------
# Voortgang
# ---------------------------------------------------------------------------

def lijnen(grootte: int) -> list[list[int]]:
    """Alle rijen, kolommen en de twee diagonalen als lijsten posities."""
    rijen = [[r * grootte + k for k in range(grootte)] for r in range(grootte)]
    kolommen = [[r * grootte + k for r in range(grootte)] for k in range(grootte)]
    diagonalen = [[i * grootte + i for i in range(grootte)], [i * grootte + (grootte - 1 - i) for i in range(grootte)]]
    return rijen + kolommen + diagonalen


def voortgang(grootte: int, af: set[int]) -> Voortgang:
    totaal = grootte * grootte
    af = {p for p in af if 0 <= p < totaal}
    volle = sum(1 for lijn in lijnen(grootte) if all(p in af for p in lijn))
    return Voortgang(vakjes=len(af), totaal=totaal, lijnen=volle, vol=len(af) == totaal)


def afgevinkt(inzendingen: Iterable[Mapping], team_id: str) -> dict[str, Mapping]:
    """{vakje_id: eerste goedgekeurde inzending} voor één team."""
    uit: dict[str, Mapping] = {}
    for i in sorted(inzendingen, key=lambda i: str(i.get("created_at") or "")):
        if i.get("team_id") == team_id and i.get("status") == GOEDGEKEURD and i.get("vakje_id"):
            uit.setdefault(str(i["vakje_id"]), i)
    return uit


def ranglijst(grootte: int, teams: Iterable[Team], vakjes: Iterable[Vakje],
              inzendingen: list[Mapping]) -> list[tuple[Team, Voortgang]]:
    """Teams gesorteerd op lijnen, dan vakjes."""
    positie = {v.id: v.positie for v in vakjes}
    uit = []
    for t in teams:
        af = {positie[vid] for vid in afgevinkt(inzendingen, t.id) if vid in positie}
        uit.append((t, voortgang(grootte, af)))
    return sorted(uit, key=lambda tv: (-tv[1].lijnen, -tv[1].vakjes, tv[0].naam.lower()))
