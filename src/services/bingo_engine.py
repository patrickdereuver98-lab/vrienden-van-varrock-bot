"""PvM-bingo: puur rekenwerk, zonder Discord of netwerk, zodat alles los te testen is.

Een bingo heeft een vierkante kaart (grootte x grootte) met drops en één of meer teams.
Leden plaatsen een screenshot in het bingokanaal; Gemini leest uit welke drop erop staat
(`bingo_prompt` + `lees_ai_antwoord`), en `beslis` bepaalt deterministisch of het vakje
automatisch wordt afgevinkt, naar staff gaat (twijfel) of wordt afgekeurd. Een item dat niet op
de kaart staat, wordt gewoon afgekeurd: daar hoeft staff niet naar te kijken.
AI is dus alleen de ogen: of iets telt, beslist deze module (en bij twijfel de staff).
"""

from __future__ import annotations

import json
import re
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timezone
from difflib import SequenceMatcher
from zoneinfo import ZoneInfo

from src.services.osrs import normaliseer_rsn

STANDAARD_DREMPEL = 0.8
MIN_GROOTTE, MAX_GROOTTE = 3, 7

# Statussen van een inzending (gelijk aan de check in db/schema.sql).
NIEUW, GOEDGEKEURD, TWIJFEL, AFGEKEURD = "nieuw", "goedgekeurd", "twijfel", "afgekeurd"


@dataclass(frozen=True)
class Item:
    """Eén item dat telt, met eventuele andere namen (bv. 'Twisted bow' / 'tbow')."""
    naam: str
    aliassen: tuple[str, ...] = ()

    def namen(self) -> list[str]:
        return [n for n in (normaliseer(x) for x in (self.naam, *self.aliassen)) if n]


# Een eis bestaat uit één of meer sets (er hoeft er maar één af); een set bestaat uit
# onderdelen (allemaal nodig, '+'); een onderdeel bestaat uit alternatieven (één van, '/').
Onderdeel = tuple[Item, ...]
Set = tuple[Onderdeel, ...]


@dataclass(frozen=True)
class Eis:
    """Wat een tegel vraagt. `aantal` geldt per onderdeel (bv. 3x Ancient shard)."""
    sets: tuple[Set, ...]
    aantal: int = 1

    @property
    def items(self) -> list[Item]:
        """Alle items van de tegel, zonder dubbele (op naam)."""
        uit: dict[str, Item] = {}
        for s in self.sets:
            for onderdeel in s:
                for item in onderdeel:
                    uit.setdefault(normaliseer(item.naam), item)
        return list(uit.values())

    @property
    def eenvoudig(self) -> bool:
        """Precies één item, één keer: de naam van de tegel zegt dan alles."""
        return self.aantal == 1 and len(self.sets) == 1 and len(self.sets[0]) == 1 and len(self.sets[0][0]) == 1

    def tekst(self) -> str:
        """Zelfde schrijfwijze als in het dashboard: '3x A / B', 'A + B', 'A + B ; C + D'."""
        sets = " ; ".join(" + ".join(" / ".join(i.naam for i in o) for o in s) for s in self.sets)
        return f"{self.aantal}x {sets}" if self.aantal > 1 else sets


@dataclass(frozen=True)
class Vakje:
    id: str
    positie: int          # 0 .. grootte²-1, rij voor rij
    naam: str             # wat op de tegel staat, bv. 'Any Set' of 'Dragon warhammer'
    aliassen: tuple[str, ...] = ()
    eis: Eis | None = None

    @property
    def vereist(self) -> Eis:
        """De eis; oude vakjes zonder eis vragen gewoon één keer hun eigen naam."""
        return self.eis or Eis(sets=(((Item(self.naam, self.aliassen),),),))


def eis_uit_json(data: object) -> Eis | None:
    """{"aantal": 3, "sets": [[[{"naam": .., "aliassen": [..]}]]]} → Eis. Ongeldig → None."""
    if not isinstance(data, Mapping):
        return None
    sets: list[Set] = []
    for s in data.get("sets") or []:
        onderdelen: list[Onderdeel] = []
        for o in s if isinstance(s, list) else []:
            items = tuple(
                Item(str(i["naam"])[:80], tuple(str(a)[:80] for a in (i.get("aliassen") or [])[:10]))
                for i in (o if isinstance(o, list) else [])
                if isinstance(i, Mapping) and str(i.get("naam") or "").strip()
            )
            if items:
                onderdelen.append(items)
        if onderdelen:
            sets.append(tuple(onderdelen))
    if not sets:
        return None
    try:
        aantal = int(data.get("aantal") or 1)
    except (TypeError, ValueError):
        aantal = 1
    return Eis(sets=tuple(sets), aantal=min(1000, max(1, aantal)))


@dataclass(frozen=True)
class Bijdrage:
    """Een goedgekeurde inzending voor een tegel. `item` None = de hele tegel in één keer af (staff)."""
    item: str | None
    aantal: int = 1
    naam: str = ""


@dataclass(frozen=True)
class TegelStand:
    gehaald: int
    nodig: int
    af: bool
    door: tuple[str, ...] = ()

    def tekst(self) -> str:
        return f"{self.gehaald}/{self.nodig}"


def _past(item: str, onderdeel: Onderdeel) -> bool:
    doel = normaliseer(item)
    return any(doel in i.namen() for i in onderdeel)


def tegel_stand(eis: Eis, bijdragen: Iterable[Bijdrage]) -> TegelStand:
    """Hoe ver een team is met één tegel. De set die het verst is, telt."""
    bijdragen = list(bijdragen)
    door = tuple(dict.fromkeys(b.naam for b in bijdragen if b.naam))
    nodig_kleinste = min(len(s) for s in eis.sets) * eis.aantal
    if any(b.item is None for b in bijdragen):
        return TegelStand(nodig_kleinste, nodig_kleinste, True, door)
    beste: tuple[float, int, int] | None = None
    for s in eis.sets:
        nodig = len(s) * eis.aantal
        gehaald = sum(min(eis.aantal, sum(b.aantal for b in bijdragen if b.item and _past(b.item, o))) for o in s)
        kandidaat = (gehaald / nodig, gehaald, nodig)
        if beste is None or kandidaat[0] > beste[0] or (kandidaat[0] == beste[0] and nodig < beste[2]):
            beste = kandidaat
    assert beste is not None
    return TegelStand(beste[1], beste[2], beste[1] >= beste[2], door)


@dataclass(frozen=True)
class Team:
    id: str
    naam: str
    rol_id: str | None = None
    leden: tuple[str, ...] = ()   # Discord-ID's
    kanalen: Mapping[str, str] = field(default_factory=dict, compare=False)  # zie bingo_kanalen.py


@dataclass(frozen=True)
class AiLezing:
    """Wat Gemini op de screenshot zag. `vakje` is het nummer op de kaart (1-based) of None."""
    vakje: int | None
    item: str
    zekerheid: float
    uitleg: str
    geen_drop: bool = False
    aantal: int = 1
    rsn: str = ""     # speler die de drop kreeg, als dat te lezen is
    datum: str = ""   # JJJJ-MM-DD, als er een datum in beeld staat


@dataclass(frozen=True)
class Beslissing:
    status: str            # goedgekeurd / twijfel / afgekeurd
    vakje_id: str | None
    reden: str
    item: str | None = None
    aantal: int = 1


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


def zoek_item(tekst: str, items: Iterable[Item]) -> Item | None:
    """Item waarvan de naam of een alias overeenkomt met `tekst`.

    Eerst exact, daarna 'zit erin' (minstens 4 tekens, zodat 'bow' niet alles raakt).
    Bij meerdere kandidaten wint de langste naam (specifiekste); bij een gelijkspel geen keus.
    """
    doel = normaliseer(tekst)
    if not doel:
        return None
    uniek: dict[str, Item] = {}
    for i in items:
        uniek.setdefault(normaliseer(i.naam), i)
    items = list(uniek.values())
    exact = [i for i in items if doel in i.namen()]
    if len(exact) == 1:
        return exact[0]
    if exact:
        return None
    kandidaten: list[tuple[int, Item]] = []
    for i in items:
        langste = max((len(n) for n in i.namen()
                       if len(n) >= 4 and (f" {n} " in f" {doel} " or (len(doel) >= 4 and f" {doel} " in f" {n} "))),
                      default=0)
        if langste:
            kandidaten.append((langste, i))
    if not kandidaten:
        return None
    kandidaten.sort(key=lambda k: -k[0])
    if len(kandidaten) > 1 and kandidaten[0][0] == kandidaten[1][0]:
        return None
    return kandidaten[0][1]


def bevat(vakje: Vakje, item: Item) -> bool:
    naam = normaliseer(item.naam)
    return any(normaliseer(i.naam) == naam for i in vakje.vereist.items)


def zoek_vakje(item: str, vakjes: Iterable[Vakje]) -> Vakje | None:
    """Het enige vakje waar `item` bij hoort; staat het item op meer tegels, dan geen keus."""
    vakjes = list(vakjes)
    gevonden = zoek_item(item, (i for v in vakjes for i in v.vereist.items))
    if gevonden is None:
        return None
    houders = [v for v in vakjes if bevat(v, gevonden)]
    return houders[0] if len(houders) == 1 else None


LEESBAAR = 0.5  # onder deze zekerheid kon de AI het item eigenlijk niet lezen
LIJKT_OP = 0.88  # 'Archer ring' ~ 'Archers ring' wel, 'Dragon pickaxe' ~ 'Dragon axe' niet


def kan_op_kaart_staan(tekst: str, vakjes: Iterable[Vakje]) -> bool:
    """Is `tekst` (bijna) de naam van een item op de kaart? Ook waar als niet duidelijk is welk.

    Ruimer dan `zoek_vakje`: een tikfout van de AI of een item dat op meer tegels staat, mag nooit
    tot een automatische afkeuring leiden.
    """
    doel = normaliseer(tekst)
    if not doel:
        return False
    for naam in {n for v in vakjes for i in v.vereist.items for n in i.namen()}:
        if naam == doel or SequenceMatcher(None, doel, naam).ratio() >= LIJKT_OP:
            return True
        if (len(naam) >= 4 and f" {naam} " in f" {doel} ") or (len(doel) >= 4 and f" {doel} " in f" {naam} "):
            return True
    return False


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
        eis = v.vereist
        if eis.eenvoudig:
            item = eis.items[0]
            alias = f" (ook: {', '.join(item.aliassen)})" if item.aliassen else ""
            regels.append(f"{v.positie + 1}. {item.naam}{alias}")
        else:
            regels.append(f"{v.positie + 1}. {v.naam}: {eis.tekst()}")
    lijst = "\n".join(regels)
    return (
        "Je controleert inzendingen voor een Old School RuneScape PvM-bingo.\n"
        "Op de screenshot moet een drop te zien zijn, bijvoorbeeld een chatbericht als "
        "'Valuable drop: ...', 'New item added to your collection log: ...', een loot-scherm "
        "of het item op de grond of in de inventory.\n\n"
        "Tegels op de bingokaart. Schrijfwijze: '3x' = zoveel keer nodig, '/' = een van deze items telt, "
        "'+' = al deze items zijn nodig (elk apart in te sturen), ';' = een andere set die ook mag.\n"
        f"{lijst}\n\n"
        "Bepaal welk item deze screenshot bewijst en bij welke tegel het hoort. Kies alleen een tegel als "
        "het item echt zichtbaar is en in de lijst staat; staat het er niet in, dan is vakje null. "
        "Gok niet op basis van de boss of de omgeving. Twijfel je, geef dan een "
        "lage zekerheid.\n"
        "Antwoord uitsluitend met JSON in deze vorm:\n"
        '{"vakje": <nummer van de tegel of null>, '
        '"item": "<itemnaam precies zoals in de lijst hierboven, of wat je ziet als het er niet in staat>", '
        '"aantal": <hoeveel van dat item de drop geeft, meestal 1>, '
        '"rsn": "<naam van de speler die deze drop kreeg, precies zoals op het scherm, of leeg als je die niet ziet>", '
        '"datum": "<datum in beeld als JJJJ-MM-DD, of leeg>", '
        '"geen_drop": <true als er geen drop te zien is>, "zekerheid": <0 tot 1>, '
        '"uitleg": "<één korte zin in het Nederlands: wat je ziet>"}'
    )


# Zo schrijft Gemini soms op dat het niets zag; dat is geen itemnaam.
GEEN_ITEM = {"", "null", "none", "geen", "geen item", "niets", "onbekend", "onbekend item", "unknown", "n a"}


def _leesbaar(waarde: object) -> str:
    tekst = waarde.strip() if isinstance(waarde, str) else ""
    return "" if normaliseer(tekst) in GEEN_ITEM else tekst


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
    try:
        aantal = int(data.get("aantal") or 1)
    except (TypeError, ValueError):
        aantal = 1
    return AiLezing(
        aantal=min(1000, max(1, aantal)),
        vakje=vakje,
        item="" if normaliseer(str(data.get("item") or "")) in GEEN_ITEM else str(data["item"]).strip()[:120],
        zekerheid=min(1.0, max(0.0, zekerheid)),
        uitleg=str(data.get("uitleg") or "")[:300],
        geen_drop=data.get("geen_drop") is True,
        rsn=_leesbaar(data.get("rsn"))[:40],
        datum=_leesbaar(data.get("datum"))[:10],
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

def niet_eigen(lezing: AiLezing, lid_rsns: Collection[str], gestart_op: datetime | None) -> str | None:
    """Reden om staff te laten kijken: de drop is van een ander, of van vóór de bingo. None = niets gezien.

    Alleen als het te lezen is: veel goede screenshots tonen geen naam of datum."""
    eigen = {normaliseer_rsn(r) for r in lid_rsns}
    if lezing.rsn and eigen and normaliseer_rsn(lezing.rsn) not in eigen:
        return f"de drop lijkt van {lezing.rsn}, niet van de inzender."
    try:
        datum = datetime.strptime(lezing.datum, "%Y-%m-%d").date() if lezing.datum else None
    except ValueError:
        datum = None
    if datum and gestart_op and datum < gestart_op.astimezone(timezone.utc).date():
        return f"de screenshot is van {datum:%d-%m-%Y}, vóór de start van de bingo."
    return None


def beslis(lezing: AiLezing | None, vakjes: Iterable[Vakje], bijdragen: Mapping[str, Sequence[Bijdrage]], *,
           drempel: float = STANDAARD_DREMPEL, automatisch: bool = True,
           lid_rsns: Collection[str] = (), gestart_op: datetime | None = None) -> Beslissing:
    """Bepaal wat er met een inzending gebeurt.

    `bijdragen`: vakje_id → wat het team al heeft goedgekeurd voor die tegel.
    Automatisch goedkeuren alleen als álles klopt: Gemini kiest een bestaande tegel, de itemnaam
    die het zag hoort bij die tegel (zelf nagerekend), het item brengt de tegel verder, de
    zekerheid haalt de drempel. Koos Gemini geen tegel en staat het item niet op de kaart, dan is het
    afgekeurd, tenzij de AI het item amper kon lezen. Bij de rest: twijfel (staff kijkt) of afgekeurd.
    Noemt Gemini wel een tegel maar een ander item, dan spreekt het zichzelf tegen: ook twijfel.
    """
    vakjes = list(vakjes)
    if lezing is None:
        return Beslissing(TWIJFEL, None, "De AI kon de screenshot niet lezen; staff kijkt ernaar.")
    per_nummer = {v.positie + 1: v for v in vakjes}
    gekozen = per_nummer.get(lezing.vakje) if lezing.vakje is not None else None
    item = zoek_item(lezing.item, gekozen.vereist.items) if gekozen and lezing.item else None
    op_naam = zoek_vakje(lezing.item, vakjes) if lezing.item else None
    bevestigd = gekozen is not None and item is not None
    vakje = gekozen if bevestigd else (gekozen or op_naam)
    if vakje is not None and item is None and lezing.item:
        item = zoek_item(lezing.item, vakje.vereist.items)

    if vakje is None:
        if lezing.geen_drop and lezing.zekerheid >= drempel:
            return Beslissing(AFGEKEURD, None, f"Geen drop van de kaart gevonden. {lezing.uitleg}".strip())
        if lezing.item and lezing.zekerheid >= LEESBAAR and not kan_op_kaart_staan(lezing.item, vakjes):
            return Beslissing(AFGEKEURD, None, f"{lezing.item} staat niet op de bingokaart.")
        if lezing.item:
            return Beslissing(TWIJFEL, None, f"De AI zag '{lezing.item}', maar het is niet duidelijk voor welke tegel.")
        return Beslissing(TWIJFEL, None, "De AI kon geen item herkennen.")
    eerder = list(bijdragen.get(vakje.id, ()))
    stand = tegel_stand(vakje.vereist, eerder)
    item_naam = item.naam if item else None
    if stand.af:
        return Beslissing(AFGEKEURD, vakje.id, f"{vakje.naam} was al afgevinkt voor dit team.", item_naam)
    if not bevestigd and gekozen is not None and op_naam is not None and gekozen.id != op_naam.id:
        return Beslissing(TWIJFEL, vakje.id,
                          f"De AI koos {gekozen.naam}, maar het item lijkt op {op_naam.naam}.", item_naam)
    if not bevestigd or item is None:
        return Beslissing(TWIJFEL, vakje.id, f"Waarschijnlijk {vakje.naam}, maar niet zeker genoeg.", item_naam)
    aantal = max(1, lezing.aantal)
    na = tegel_stand(vakje.vereist, [*eerder, Bijdrage(item.naam, aantal)])
    if na.gehaald <= stand.gehaald:
        return Beslissing(AFGEKEURD, vakje.id,
                          f"{item.naam} heeft {vakje.naam} al genoeg ({stand.tekst()}); er is iets anders nodig.",
                          item.naam, aantal)
    if lezing.zekerheid < drempel:
        return Beslissing(TWIJFEL, vakje.id,
                          f"Waarschijnlijk {item.naam} ({round(lezing.zekerheid * 100)}% zeker).", item.naam, aantal)
    if vreemd := niet_eigen(lezing, lid_rsns, gestart_op):
        return Beslissing(TWIJFEL, vakje.id, f"{item.naam} herkend, maar {vreemd}", item.naam, aantal)
    if not automatisch:
        return Beslissing(TWIJFEL, vakje.id, f"{item.naam} herkend; staff keurt goed.", item.naam, aantal)
    return Beslissing(GOEDGEKEURD, vakje.id, f"{item.naam} herkend.", item.naam, aantal)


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


def bijdragen(inzendingen: Iterable[Mapping], team_id: str) -> dict[str, list[Bijdrage]]:
    """{vakje_id: goedgekeurde bijdragen, oudste eerst} voor één team.

    Een inzending zonder item (oud, of met de hand door staff) maakt de hele tegel af.
    """
    uit: dict[str, list[Bijdrage]] = {}
    for i in sorted(inzendingen, key=lambda i: str(i.get("created_at") or "")):
        if i.get("team_id") == team_id and i.get("status") == GOEDGEKEURD and i.get("vakje_id"):
            uit.setdefault(str(i["vakje_id"]), []).append(
                Bijdrage(i.get("item") or None, max(1, int(i.get("aantal") or 1)), str(i.get("naam") or "")))
    return uit


def tegel_standen(vakjes: Iterable[Vakje], inzendingen: Iterable[Mapping], team_id: str) -> dict[str, TegelStand]:
    """{vakje_id: stand} voor elke tegel van de kaart."""
    per_vakje = bijdragen(inzendingen, team_id)
    return {v.id: tegel_stand(v.vereist, per_vakje.get(v.id, [])) for v in vakjes}


def ranglijst(grootte: int, teams: Iterable[Team], vakjes: Iterable[Vakje],
              inzendingen: list[Mapping]) -> list[tuple[Team, Voortgang]]:
    """Teams gesorteerd op lijnen, dan vakjes."""
    vakjes = list(vakjes)
    uit = []
    for t in teams:
        standen = tegel_standen(vakjes, inzendingen, t.id)
        af = {v.positie for v in vakjes if standen[v.id].af}
        uit.append((t, voortgang(grootte, af)))
    return sorted(uit, key=lambda tv: (-tv[1].lijnen, -tv[1].vakjes, tv[0].naam.lower()))


# ---------------------------------------------------------------------------
# Kaartplaatje laten lezen (voorstel voor de tegels)
# ---------------------------------------------------------------------------

def kaart_lees_prompt(grootte: int, kop: bool) -> str:
    """Opdracht voor Gemini: welke OSRS-items staan er op elke tegel van een geüploade kaart?"""
    kopregel = "De bovenste rij is een kop (bijvoorbeeld de letters BINGO) en telt niet mee. " if kop else ""
    return (
        f"Dit is een Old School RuneScape PvM-bingokaart van {grootte} bij {grootte} tegels. {kopregel}"
        "De tegels zijn rij voor rij genummerd vanaf 1 (linksboven), vaak staat het nummer er klein in. "
        "Op elke tegel staan plaatjes van OSRS-items, soms met een woord erbij.\n\n"
        "Schrijf per tegel op wat er gehaald moet worden, met de officiële itemnamen van de OSRS Wiki, "
        "in deze schrijfwijze:\n"
        "- één item: 'Dragon warhammer'\n"
        "- een aantal ('3x' op de tegel): '3x Black mask'\n"
        "- 'Or' of 'Any' (een van de items telt): 'Noxious point / Noxious blade / Noxious pommel'\n"
        "- '+' (alle items nodig): 'Item A + Item B'\n"
        "- 'Set' of '(Mix) Set' (alle onderdelen nodig; bij Mix mag elk onderdeel uit een andere variant "
        "komen): 'Helm A / Helm B + Body A / Body B + Legs A / Legs B'\n"
        "- 'Any Set' (een complete set, welke maakt niet uit): sets scheiden met ' ; '\n"
        "- 'Any Piece': alle onderdelen met ' / ' ertussen\n"
        "Geef de tegel ook een korte titel als er een woord als 'Any Set' op staat of als de eis lang is.\n"
        "Gok niet: herken je een item niet zeker, geef dan je beste gok met een lage zekerheid.\n\n"
        "Antwoord uitsluitend met JSON:\n"
        '{"tegels": [{"nummer": 1, "titel": "<kort, of leeg>", "eis": "<schrijfwijze hierboven>", '
        '"zekerheid": <0 tot 1>}]}'
    )


def lees_kaart_antwoord(tekst: str | None, grootte: int, drempel: float = 0.7) -> tuple[list[str], int]:
    """JSON van Gemini → regels als '1. Titel: eis' (twijfelgevallen met '# controleren').

    Geeft ([], 0) bij een ongeldig antwoord. Ontbrekende tegels krijgen een lege regel met '# ?'.
    """
    if not tekst:
        return [], 0
    blok = re.search(r"\{.*\}", tekst, re.S)
    try:
        data = json.loads(blok.group(0)) if blok else None
    except (ValueError, TypeError):
        data = None
    if not isinstance(data, Mapping) or not isinstance(data.get("tegels"), list):
        return [], 0
    totaal = grootte * grootte
    per_nummer: dict[int, Mapping] = {}
    for t in data["tegels"]:
        if not isinstance(t, Mapping):
            continue
        try:
            nummer = int(t.get("nummer"))
        except (TypeError, ValueError):
            continue
        if 1 <= nummer <= totaal and nummer not in per_nummer:
            per_nummer[nummer] = t
    if not per_nummer:
        return [], 0
    regels: list[str] = []
    twijfel = 0
    for nummer in range(1, totaal + 1):
        t = per_nummer.get(nummer)
        eis = " ".join(str((t or {}).get("eis") or "").replace("#", "").split())[:400]
        titel = " ".join(str((t or {}).get("titel") or "").replace(":", "").replace("#", "").split())[:60]
        try:
            zeker = float((t or {}).get("zekerheid") or 0)
        except (TypeError, ValueError):
            zeker = 0.0
        if not eis:
            regels.append(f"{nummer}. ?  # niet gelezen")
            twijfel += 1
            continue
        regel = f"{nummer}. {titel}: {eis}" if titel else f"{nummer}. {eis}"
        if zeker < drempel:
            regel += "  # controleren"
            twijfel += 1
        regels.append(regel)
    return regels, twijfel


def team_suggesties(namen: list[str], invoer: str, max_aantal: int = 25) -> list[str]:
    """Teamnamen voor autocomplete: eerst namen die met de invoer beginnen, dan namen waar hij in staat."""
    zoek = invoer.strip().lower()
    begin = [n for n in namen if n.lower().startswith(zoek)]
    midden = [n for n in namen if zoek in n.lower() and n not in begin]
    return (begin + midden)[:max_aantal]
