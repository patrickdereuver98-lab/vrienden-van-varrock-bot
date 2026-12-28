"""Drop-events (zoals het Barrows-event): controles, telling en prijzen. Puur, zonder Discord.

Spelers leveren binnen een tijdvak screenshots in van drops (bv. Barrows-uniques). Gemini is
alleen de ogen: het leest RSN, datum/tijd, wachtwoord en items van de screenshot. Of dat klopt,
beslist deze module zelf (les 17 in AGENTS.md). Daarna telt ze per speler, verdeelt de pot naar
rato van het aantal items en kiest de hoofdprijs (meeste items; gelijkspel → laagste totale
waarde → wie zijn laatste item het eerst had).
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from src.services.bingo_engine import Item, zoek_item
from src.services.icoon_herkenning import IcoonLezing
from src.services.osrs import normaliseer_rsn

GOEDGEKEURD = "goedgekeurd"
TWIJFEL = "twijfel"
AFGEKEURD = "afgekeurd"

GOED = "goed"
FOUT = "fout"

MAX_ITEMS = 100
STANDAARD_DREMPEL = 0.8

# Icoon-check (aanvulling op Gemini): uit, schaduw (alleen laten zien wat hij vindt) of aan (telt mee).
ICOON_MODI = ("uit", "schaduw", "aan")


# ---------------------------------------------------------------------------
# Regels van een event (events.regels, jsonb)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class DropRegels:
    items: tuple[str, ...] = ()
    pot_gp: int = 0
    hoofdprijs_gp: int = 0
    afronding_gp: int = 10_000          # potdelen naar beneden afronden, zodat er nooit meer uitgaat dan de pot
    drempel: float = STANDAARD_DREMPEL  # minimale zekerheid van Gemini voor automatisch goedkeuren
    automatisch: bool = True            # uit = staff keurt alles zelf goed
    tijd_controleren: bool = True       # uit = alleen voor een testevent met oude screenshots
    rsn_controleren: bool = True        # uit = staff post screenshots voor anderen (RSN hoort niet bij de poster)
    screenshot_tijdzone: str = "UTC"    # de Clan Events-plugin toont UTC
    marge_minuten: int = 15             # zo lang na het einde mag je nog inleveren
    dubbel_minuten: int = 2             # zelfde speler + item binnen zoveel minuten = waarschijnlijk dezelfde drop
    icoon_modus: str = "schaduw"        # zie ICOON_MODI
    dink: bool = False                  # proef: drops via de Dink-plugin aannemen, staff keurt ze goed


def _getal(waarde: object, standaard: int, minimum: int = 0, maximum: int = 10**12) -> int:
    try:
        return max(minimum, min(maximum, int(float(str(waarde)))))
    except (TypeError, ValueError):
        return standaard


def regels_uit_json(data: object) -> DropRegels:
    """Robuust inlezen; ontbrekende of rare waarden krijgen de standaard."""
    if not isinstance(data, Mapping):
        return DropRegels()
    items = data.get("items")
    namen: list[str] = []
    if isinstance(items, list):
        for i in items:
            naam = str(i).strip()[:80] if i else ""
            if naam and naam.lower() not in {n.lower() for n in namen}:
                namen.append(naam)
    try:
        drempel = min(1.0, max(0.0, float(data.get("drempel", STANDAARD_DREMPEL))))
    except (TypeError, ValueError):
        drempel = STANDAARD_DREMPEL
    tz = str(data.get("screenshot_tijdzone") or "UTC")
    try:
        ZoneInfo(tz)
    except (KeyError, ValueError):
        tz = "UTC"
    return DropRegels(
        items=tuple(namen[:MAX_ITEMS]),
        pot_gp=_getal(data.get("pot_gp"), 0),
        hoofdprijs_gp=_getal(data.get("hoofdprijs_gp"), 0),
        afronding_gp=_getal(data.get("afronding_gp"), 10_000, 1),
        drempel=drempel,
        automatisch=data.get("automatisch") is not False,
        tijd_controleren=data.get("tijd_controleren") is not False,
        rsn_controleren=data.get("rsn_controleren") is not False,
        screenshot_tijdzone=tz,
        marge_minuten=_getal(data.get("marge_minuten"), 15, 0, 24 * 60),
        dubbel_minuten=_getal(data.get("dubbel_minuten"), 2, 0, 60),
        icoon_modus=modus if (modus := str(data.get("icoon_modus") or "schaduw")) in ICOON_MODI else "schaduw",
        dink=data.get("dink") is True,
    )


def inlever_einde(eind: datetime, regels: DropRegels) -> datetime:
    return eind + timedelta(minutes=regels.marge_minuten)


def inleveren_open(nu: datetime, start: datetime, eind: datetime, regels: DropRegels) -> bool:
    return start <= nu < inlever_einde(eind, regels)


# ---------------------------------------------------------------------------
# Wat Gemini zag
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class DropLezing:
    rsn: str = ""
    datum: str = ""
    tijd: str = ""
    tijd_bron: str = "onbekend"        # plugin / ingame_chat / onbekend
    wachtwoord: str = ""
    plugin_zichtbaar: bool = False
    bron: str = "anders"               # chest / clanchat / beide / anders
    items: tuple[tuple[str, int], ...] = ()
    ontvangers: tuple[tuple[str, str], ...] = ()  # (item, speler in de chatregel) voor drops uit de chat
    zekerheid: float = 0.0
    lijkt_bewerkt: bool = False
    geen_drop: bool = False
    kist_waarde: int = 0               # uit "Your chest is worth around X coins" (0 = niet te zien)
    uitleg: str = ""


KIST_ZONDER_ITEM = 30_000  # een Barrows-kist zonder uniek item is zelden meer waard


def drop_prompt(items: Sequence[str]) -> str:
    """Opdracht voor Gemini. Het wachtwoord staat er bewust niet in: Gemini moet het lezen, niet raden."""
    lijst = "\n".join(f"- {i}" for i in items)
    return (
        "Je controleert inzendingen voor een Old School RuneScape clan-event. Spelers sturen een screenshot "
        "van een drop. Lees alleen wat er echt op de screenshot staat; gok niets.\n\n"
        "Zoek naar:\n"
        "1. De RSN (spelersnaam), bv. in de overlay van de RuneLite-plugin 'Clan Events', bij een chatbericht "
        "of linksonder in het chatvenster.\n"
        "2. Datum en tijd, meestal in de Clan Events-overlay. Op mobiel staat de tijd soms alleen bij de "
        "in-game chatberichten.\n"
        "3. Het eventwachtwoord in de Clan Events-overlay (of getypt in de chat). De overlay is een klein "
        "tekstvak in het spelscherm in de vorm '<wachtwoord> <DD/MM/JJJJ> <UU:MM> UTC'; het eerste woord "
        "is het wachtwoord. Een datum alleen rechtsonder bij de chattabs is NIET de overlay.\n"
        "4. Welke items uit onderstaande lijst als drop te zien zijn: in het beloningsscherm van de kist "
        "(chest) of in een clanchatbericht zoals 'X received a drop: ...' of 'Valuable drop'.\n\n"
        f"Items die meetellen:\n{lijst}\n\n"
        "Tel alleen items uit deze lijst. Staat hetzelfde item er in kist én clanchat, dan is dat één drop.\n"
        "In de clanchat staan ook drops van ANDERE spelers. Zet daarom bij elk item uit een chatregel in "
        "'ontvanger' de naam van de speler die het volgens die regel kreeg. Bij een persoonlijke melding zonder "
        "naam ('Valuable drop: ...') is dat de speler zelf: vul dan zijn RSN in. Komt het item alleen uit de kist, "
        "laat 'ontvanger' dan leeg.\n"
        "Bekijk ELK icoon in het venster 'Barrows chest' apart. Een Barrows-kist geeft verder alleen: munten "
        "(coins), runes, bolt racks, een half key, een dragon med helm of een clue scroll. Elk ander icoon in de "
        "kist is dus vrijwel zeker een Barrows-item: kies het best passende item uit de lijst. Wapens zijn kleine "
        "iconen: Ahrim's staff (lange staf), Dharok's greataxe (grote bijl), Guthan's warspear (speer), "
        "Karil's crossbow (kruisboog), Torag's hammers (twee hamers), Verac's flail (knots met stekelbal, lijkt op "
        "een houweel). Een item dat al in het collection log staat, komt niet in de chat; kijk dus vooral naar "
        "de kist. Twijfel je welk item het is, noem dan je beste gok en geef een lagere zekerheid; zet geen_drop "
        "alleen op true als er echt niets anders dan bovenstaande gewone beloningen in de kist ligt.\n"
        "Antwoord uitsluitend met JSON in deze vorm:\n"
        '{"rsn": "<naam of leeg>", "datum": "<JJJJ-MM-DD of leeg>", "tijd": "<UU:MM of UU:MM:SS of leeg>", '
        '"tijd_bron": "<plugin | ingame_chat | onbekend>", "wachtwoord": "<precies zoals te zien, of leeg>", '
        '"plugin_zichtbaar": <true als de Clan Events-overlay te zien is>, '
        '"bron": "<chest | clanchat | beide | anders>", '
        '"items": [{"naam": "<itemnaam precies zoals in de lijst>", "aantal": 1, "ontvanger": "<speler of leeg>"}], '
        '"geen_drop": <true als er geen item uit de lijst te zien is>, '
        '"kist_waarde": <het getal uit de chatregel "Your chest is worth around X coins", of 0>, '
        '"lijkt_bewerkt": <true als de screenshot bewerkt of in elkaar geplakt lijkt>, '
        '"zekerheid": <0 tot 1, hoe zeker je alles goed gelezen hebt>, '
        '"uitleg": "<één korte zin in het Nederlands: wat je ziet>"}'
    )


def _tekst(data: Mapping, sleutel: str, lengte: int) -> str:
    waarde = data.get(sleutel)
    return str(waarde).strip()[:lengte] if waarde not in (None, False) else ""


def lees_drop_antwoord(tekst: str | None) -> DropLezing | None:
    """Zet het JSON-antwoord van Gemini om. Ongeldig of leeg → None (dan kijkt staff)."""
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
    items: list[tuple[str, int]] = []
    ontvangers: list[tuple[str, str]] = []
    ruwe = data.get("items")
    if isinstance(ruwe, list):
        for r in ruwe[:20]:
            if isinstance(r, Mapping):
                naam = _tekst(r, "naam", 120)
                aantal = _getal(r.get("aantal") or 1, 1, 1, 100)
            else:
                naam, aantal = str(r or "").strip()[:120], 1
            if naam:
                items.append((naam, aantal))
                if isinstance(r, Mapping) and (van := _tekst(r, "ontvanger", 40)):
                    ontvangers.append((naam, van))
    try:
        zekerheid = min(1.0, max(0.0, float(data.get("zekerheid") or 0)))
    except (TypeError, ValueError):
        zekerheid = 0.0
    tijd_bron = _tekst(data, "tijd_bron", 20).lower()
    return DropLezing(
        rsn=_tekst(data, "rsn", 40),
        datum=_tekst(data, "datum", 20),
        tijd=_tekst(data, "tijd", 20),
        tijd_bron=tijd_bron if tijd_bron in ("plugin", "ingame_chat") else "onbekend",
        wachtwoord=_tekst(data, "wachtwoord", 80),
        plugin_zichtbaar=data.get("plugin_zichtbaar") is True,
        bron=_tekst(data, "bron", 20).lower() or "anders",
        items=tuple(items),
        ontvangers=tuple(ontvangers),
        zekerheid=zekerheid,
        lijkt_bewerkt=data.get("lijkt_bewerkt") is True,
        geen_drop=data.get("geen_drop") is True,
        kist_waarde=_kist_waarde(data.get("kist_waarde")),
        uitleg=_tekst(data, "uitleg", 300),
    )


def lezing_json(lezing: DropLezing) -> dict:
    """Voor `event_inzendingen.ai` (het dashboard toont dit bij het nakijken)."""
    return {
        "rsn": lezing.rsn, "datum": lezing.datum, "tijd": lezing.tijd, "tijd_bron": lezing.tijd_bron,
        "wachtwoord": lezing.wachtwoord, "plugin_zichtbaar": lezing.plugin_zichtbaar, "bron": lezing.bron,
        "items": [{"naam": n, "aantal": a} for n, a in lezing.items], "zekerheid": lezing.zekerheid,
        "lijkt_bewerkt": lezing.lijkt_bewerkt, "geen_drop": lezing.geen_drop, "uitleg": lezing.uitleg,
        "kist_waarde": lezing.kist_waarde, "ontvangers": [list(o) for o in lezing.ontvangers],
    }


def _kist_waarde(waarde: object) -> int:
    try:
        return max(0, int(str(waarde).replace(",", "").replace(".", "").strip() or 0))
    except ValueError:
        return 0


# ---------------------------------------------------------------------------
# Losse controles
# ---------------------------------------------------------------------------

def normaliseer_wachtwoord(tekst: str) -> str:
    """'Broeder-liefde ' → 'broederliefde' (alleen letters en cijfers, kleine letters)."""
    return re.sub(r"[^0-9a-z]", "", (tekst or "").lower())


def afstand(a: str, b: str) -> int:
    """Levenshtein-afstand (aantal letters toevoegen, weghalen of vervangen)."""
    if a == b:
        return 0
    vorige = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        huidige = [i]
        for j, cb in enumerate(b, 1):
            huidige.append(min(vorige[j] + 1, huidige[j - 1] + 1, vorige[j - 1] + (ca != cb)))
        vorige = huidige
    return vorige[-1]


_DATUM_ISO = re.compile(r"^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$")
_DATUM_NL = re.compile(r"^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$")
_TIJD = re.compile(r"^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$")


def lees_datum(tekst: str) -> date | None:
    """'2026-12-20', '20-12-2026' of '20/12/26'. Onleesbaar → None."""
    t = (tekst or "").strip()
    try:
        if m := _DATUM_ISO.match(t):
            return date(int(m[1]), int(m[2]), int(m[3]))
        if m := _DATUM_NL.match(t):
            jaar = int(m[3])
            return date(jaar + 2000 if jaar < 100 else jaar, int(m[2]), int(m[1]))
    except ValueError:
        return None
    return None


def lees_tijd(tekst: str) -> time | None:
    m = _TIJD.match((tekst or "").strip())
    if not m:
        return None
    try:
        return time(int(m[1]), int(m[2]), int(m[3] or 0))
    except ValueError:
        return None


@dataclass(frozen=True)
class Controle:
    naam: str        # wachtwoord / tijd / rsn / items / dubbel / zekerheid / plugin / bewerkt
    uitkomst: str    # goed / twijfel / fout
    tekst: str


@dataclass(frozen=True)
class EerderItem:
    """Een eerder ingeleverd item van dezelfde speler (goedgekeurd of nog na te kijken)."""
    item: str
    moment: datetime | None


@dataclass(frozen=True)
class Context:
    start: datetime
    eind: datetime
    geplaatst_op: datetime
    wachtwoord: str
    lid_rsns: frozenset[str] = frozenset()      # genormaliseerde RSN's van de indiener (koppeling)
    eerder: tuple[EerderItem, ...] = ()
    event_tijdzone: str = "Europe/Amsterdam"


@dataclass(frozen=True)
class DropBesluit:
    status: str
    items: tuple[tuple[str, int], ...]
    screenshot_tijd: datetime | None
    rsn: str
    controles: tuple[Controle, ...]
    reden: str

    @property
    def aantal(self) -> int:
        return sum(a for _, a in self.items)


def _hhmm(moment: datetime, tz: str) -> str:
    return moment.astimezone(ZoneInfo(tz)).strftime("%d-%m %H:%M")


def controleer_wachtwoord(gelezen: str, juist: str, zekerheid: float, drempel: float,
                          overlay_zichtbaar: bool = True) -> Controle:
    """Geen overlay en geen wachtwoord bij een zekere lezing = afgekeurd (Patrick, 2026-12-19).

    Eén letter verschil bij een lang wachtwoord telt als goed: het OSRS-lettertype haalt u/w en i/l door elkaar."""
    g, j = normaliseer_wachtwoord(gelezen), normaliseer_wachtwoord(juist)
    if not j:
        return Controle("wachtwoord", GOED, "Geen wachtwoord ingesteld.")
    if not g:
        if not overlay_zichtbaar and zekerheid >= drempel:
            return Controle("wachtwoord", FOUT, "Geen eventwachtwoord op de screenshot.")
        return Controle("wachtwoord", TWIJFEL, "Wachtwoord niet te lezen.")
    if g == j:
        return Controle("wachtwoord", GOED, "Wachtwoord klopt.")
    if len(j) >= 8 and afstand(g, j) <= 1:
        return Controle("wachtwoord", GOED, f"Wachtwoord klopt ('{gelezen}', één letter anders gelezen).")
    if afstand(g, j) <= 2:
        return Controle("wachtwoord", TWIJFEL, f"Wachtwoord lijkt erop ('{gelezen}').")
    if zekerheid >= drempel:
        return Controle("wachtwoord", FOUT, f"Verkeerd wachtwoord ('{gelezen}').")
    return Controle("wachtwoord", TWIJFEL, f"Wachtwoord onduidelijk ('{gelezen}').")


def screenshot_momenten(lezing: DropLezing, regels: DropRegels, event_tz: str) -> tuple[datetime, datetime] | None:
    """(moment volgens de verwachte tijdzone, moment volgens de andere) of None als datum/tijd ontbreekt.

    De Clan Events-plugin toont UTC; in-game chat (mobiel) toont de tijd van het toestel, dus
    Nederlandse tijd. De andere lezing gebruikt de engine alleen om 'twijfel' te geven."""
    d, t = lees_datum(lezing.datum), lees_tijd(lezing.tijd)
    if d is None or t is None:
        return None
    verwacht = event_tz if lezing.tijd_bron == "ingame_chat" else regels.screenshot_tijdzone
    ander = regels.screenshot_tijdzone if verwacht == event_tz else event_tz
    naief = datetime.combine(d, t)
    return (naief.replace(tzinfo=ZoneInfo(verwacht)).astimezone(timezone.utc),
            naief.replace(tzinfo=ZoneInfo(ander)).astimezone(timezone.utc))


def controleer_tijd(lezing: DropLezing, regels: DropRegels, ctx: Context) -> tuple[Controle, datetime | None]:
    momenten = screenshot_momenten(lezing, regels, ctx.event_tijdzone)
    if not regels.tijd_controleren:
        moment = momenten[0] if momenten else None
        return Controle("tijd", GOED, "Tijd niet gecontroleerd (testevent)."), moment
    if momenten is None:
        d = lees_datum(lezing.datum)
        if d is not None:
            tz = ZoneInfo(ctx.event_tijdzone)
            dagen = {(ctx.start - timedelta(days=1)).astimezone(tz).date() + timedelta(days=i)
                     for i in range((ctx.eind - ctx.start).days + 3)}
            if d not in dagen:
                return Controle("tijd", FOUT, f"De datum op de screenshot ({d:%d-%m}) valt buiten het event."), None
        wat = "geen datum" if lees_tijd(lezing.tijd) else "geen datum en tijd"
        return Controle("tijd", TWIJFEL, f"Op de screenshot staat {wat} die ik kan lezen."), None
    moment, ander = momenten
    speling = timedelta(minutes=1)
    van, tot = ctx.start - speling, ctx.eind + speling
    if van <= moment <= tot:
        if moment > ctx.geplaatst_op + timedelta(minutes=5):
            return Controle("tijd", TWIJFEL, "De tijd op de screenshot ligt ná het moment van posten."), moment
        return Controle("tijd", GOED, f"Tijd klopt ({_hhmm(moment, ctx.event_tijdzone)})."), moment
    if van <= ander <= tot:
        return Controle("tijd", TWIJFEL, "Tijd past alleen in een andere tijdzone dan verwacht."), ander
    return Controle("tijd", FOUT, f"Buiten de eventtijd ({_hhmm(moment, ctx.event_tijdzone)})."), moment


def controleer_rsn(rsn: str, ctx: Context) -> Controle:
    if not rsn:
        return Controle("rsn", TWIJFEL, "RSN niet te lezen.")
    if not ctx.lid_rsns:
        return Controle("rsn", TWIJFEL, f"{rsn}: je Discord is nog niet aan een RSN gekoppeld.")
    if normaliseer_rsn(rsn) in ctx.lid_rsns:
        return Controle("rsn", GOED, f"RSN {rsn} hoort bij jou.")
    return Controle("rsn", TWIJFEL, f"RSN {rsn} hoort niet bij jouw gekoppelde account.")


def controleer_ontvanger(lezing: DropLezing, regels: DropRegels, ctx: Context) -> Controle | None:
    """Een drop uit de clanchat kan van een ander zijn. None = niets op aan te merken.

    Alleen twijfel, nooit afkeuren: een misgelezen letter in een naam mag geen drop kosten."""
    toegestaan = [Item(n) for n in regels.items]
    telt = [(item.naam, van) for naam, van in lezing.ontvangers if (item := zoek_item(naam, toegestaan))]
    # Zonder RSN-controle (staff post voor anderen) telt de speler die op de screenshot speelt.
    zelf = set(ctx.lid_rsns) if regels.rsn_controleren else set()
    if lezing.rsn and (not regels.rsn_controleren or not zelf):
        zelf.add(normaliseer_rsn(lezing.rsn))
    if anders := [f"{naam} van {van}" for naam, van in telt if normaliseer_rsn(van) not in zelf]:
        return Controle("ontvanger", TWIJFEL, f"Volgens de chat is {', '.join(anders)}, niet van jou.")
    if lezing.bron == "clanchat" and lezing.items and not telt:
        return Controle("ontvanger", TWIJFEL, "Ik kan niet lezen wie deze drop kreeg.")
    return None


def na_vinkje(rijen: Sequence[Mapping]) -> tuple[list[Mapping], list[Mapping], bool]:
    """Staff zet ✅ onder een bericht met een of meer screenshots: (goedkeuren, zelfde drop, kan niet hier).

    Het vinkje geldt voor wat nog open staat. Is er niets open en niets goedgekeurd, dan draait staff een
    afkeuring terug. Kist en chat van één drop tellen samen één keer. Een screenshot zonder item, of met deels
    dezelfde items, kan alleen in het dashboard: daar kiest staff wat telt."""
    goed = [r for r in rijen if r.get("status") == GOEDGEKEURD]
    doel = [r for r in rijen if r.get("status") == TWIJFEL]
    if not doel and not goed:
        doel = [r for r in rijen if r.get("status") == AFGEKEURD]

    def namen(r: Mapping) -> set[str]:
        return {str(i.get("naam") or "").lower() for i in r.get("items") or [] if isinstance(i, Mapping)} - {""}

    gezien = {n for r in goed for n in namen(r)}
    keuren, zelfde, in_dashboard = [], [], False
    for r in sorted(doel, key=lambda r: -len(namen(r))):  # de volledigste eerst
        eigen = namen(r)
        if not eigen or (eigen & gezien and not eigen <= gezien):
            in_dashboard = True
        elif eigen <= gezien:
            zelfde.append(r)
        else:
            keuren.append(r)
            gezien |= eigen
    return keuren, zelfde, in_dashboard


def herken_items(lezing: DropLezing, toegestaan: Sequence[str]) -> tuple[tuple[tuple[str, int], ...], list[str]]:
    """(items uit de lijst met aantal, namen die Gemini zag maar niet in de lijst staan)."""
    kandidaten = [Item(n) for n in toegestaan]
    gevonden: dict[str, int] = {}
    onbekend: list[str] = []
    for naam, aantal in lezing.items:
        item = zoek_item(naam, kandidaten)
        if item is None:
            onbekend.append(naam)
        else:
            gevonden[item.naam] = gevonden.get(item.naam, 0) + aantal
    return tuple(gevonden.items()), onbekend


def _pct(score: float) -> str:
    return f"{round(score * 100)}%"


def icoon_controle(items: tuple[tuple[str, int], ...], iconen: IcoonLezing
                   ) -> tuple[tuple[tuple[str, int], ...], Controle, bool]:
    """Wat de icoon-check zegt naast Gemini: (items, controle, vervangt die de items-controle).

    Een zeker icoon telt als bewijs; een hint (rare schaal, telefoon) laat staff alleen kijken.
    Spreken AI en icoon elkaar tegen, dan kijkt staff."""
    if not iconen.kist_gevonden:
        return items, Controle("iconen", GOED, "Geen kistvenster gevonden; alleen de AI telt."), False
    zeker: dict[str, int] = {}
    for v in iconen.zeker():
        zeker[v.naam] = zeker.get(v.naam, 0) + 1
    beste: dict[str, float] = {}
    for v in iconen.vondsten:
        beste[v.naam] = max(beste.get(v.naam, 0.0), v.score)
    hints = [n for n in beste if n not in zeker]

    def lijst(namen: Iterable[str]) -> str:
        return ", ".join(f"{n} ({_pct(beste[n])})" for n in namen)

    gezien = {n.lower() for n, _ in items}
    bekend = {n.lower() for n in beste}
    if not items:
        if zeker:
            return (tuple(zeker.items()),
                    Controle("items", GOED, f"Aan het icoon herkend in de kist: {lijst(zeker)}."), True)
        if hints:
            return items, Controle("items", TWIJFEL, f"In de kist lijkt {lijst(hints)} te liggen; staff kijkt."), True
        return items, Controle("iconen", GOED, "Ook aan de iconen geen item uit de lijst herkend."), False
    anders = [n for n in zeker if n.lower() not in gezien]
    if not gezien <= bekend and anders:
        ai = ", ".join(n for n, _ in items if n.lower() not in bekend)
        return items, Controle("iconen", TWIJFEL, f"De AI zag {ai}, maar in de kist ligt {lijst(anders)}."), False
    if not gezien & bekend:
        return items, Controle("iconen", GOED, "Item niet aan zijn icoon herkend in de kist; de AI telt."), False
    extra = {n: a for n, a in zeker.items() if n.lower() not in gezien}
    if extra:
        alle = (*items, *extra.items())
        namen = ", ".join(n for n, _ in items)
        return alle, Controle("items", GOED, f"Gezien: {namen}; aan het icoon ook {lijst(extra)}."), True
    bevestigd = lijst(n for n in beste if n.lower() in gezien)
    return items, Controle("iconen", GOED, f"Iconen bevestigen: {bevestigd}."), False


# ---------------------------------------------------------------------------
# Beslissen
# ---------------------------------------------------------------------------

def beslis(lezing: DropLezing | None, regels: DropRegels, ctx: Context,
           iconen: IcoonLezing | None = None) -> DropBesluit:
    """Alle controles; alleen als álles goed is, keurt de bot automatisch goed.

    `iconen` is wat de icoon-check in de kist zag (`icoon_herkenning`); hoe zwaar dat telt,
    hangt af van `regels.icoon_modus`.

    Eén 'fout' (verkeerd wachtwoord, buiten de tijd, geen item) = afgekeurd. Anders maakt één
    twijfelpunt de hele inzending 'twijfel', met alle redenen erbij voor staff."""
    if lezing is None:
        c = Controle("ai", TWIJFEL, "De AI kon de screenshot niet lezen; staff kijkt ernaar.")
        return DropBesluit(TWIJFEL, (), None, "", (c,), c.tekst)

    controles: list[Controle] = []
    items, onbekend = herken_items(lezing, regels.items)
    if items:
        namen = ", ".join(f"{a}x {n}" if a > 1 else n for n, a in items)
        controles.append(Controle("items", GOED, f"Gezien: {namen}."))
    elif lezing.geen_drop and (lezing.kist_waarde >= KIST_ZONDER_ITEM
                               or (lezing.bron in ("chest", "beide") and not lezing.kist_waarde)):
        # Kleine wapen-iconen mist de AI soms (Verac's brassard, 19-12): bij een kist liever staff laten kijken.
        waard = f" (kist {gp_tekst(lezing.kist_waarde)} waard)" if lezing.kist_waarde else ""
        controles.append(Controle("items", TWIJFEL, f"Geen item herkend{waard}; staff kijkt het na."))
    elif lezing.geen_drop and lezing.zekerheid >= regels.drempel:
        controles.append(Controle("items", FOUT, "Geen drop van de lijst te zien."))
    else:
        wat = f"'{', '.join(onbekend)}'" if onbekend else "geen item"
        controles.append(Controle("items", TWIJFEL, f"De AI zag {wat}, niet (zeker) een item van de lijst."))

    if iconen is not None and regels.icoon_modus != "uit":
        nieuw_items, icoon, vervangt = icoon_controle(items, iconen)
        if regels.icoon_modus == "aan":
            items = nieuw_items
            if vervangt:
                controles[0] = icoon
            else:
                controles.append(icoon)
        else:  # schaduw: alleen laten zien wat de icoon-check zou doen
            controles.append(Controle("iconen", GOED, f"Icoon-check (proef, telt nog niet mee): {icoon.tekst}"))

    overlay = lezing.plugin_zichtbaar or lezing.tijd_bron == "ingame_chat"
    controles.append(controleer_wachtwoord(lezing.wachtwoord, ctx.wachtwoord, lezing.zekerheid, regels.drempel,
                                           overlay))
    tijd, moment = controleer_tijd(lezing, regels, ctx)
    controles.append(tijd)
    if regels.rsn_controleren:
        controles.append(controleer_rsn(lezing.rsn, ctx))
    if ontvanger := controleer_ontvanger(lezing, regels, ctx):
        controles.append(ontvanger)

    if not lezing.plugin_zichtbaar and lezing.tijd_bron != "ingame_chat":
        controles.append(Controle("plugin", TWIJFEL, "De Clan Events-plugin is niet te zien."))
    if lezing.lijkt_bewerkt:
        controles.append(Controle("bewerkt", TWIJFEL, "De screenshot lijkt bewerkt."))
    if lezing.zekerheid < regels.drempel:
        controles.append(Controle("zekerheid", TWIJFEL, f"De AI is maar {round(lezing.zekerheid * 100)}% zeker."))
    if moment is not None and items:
        venster = timedelta(minutes=regels.dubbel_minuten)
        for naam, _ in items:
            if any(e.item.lower() == naam.lower() and e.moment is not None and abs(e.moment - moment) <= venster
                   for e in ctx.eerder):
                controles.append(Controle("dubbel", TWIJFEL, f"{naam} is rond dezelfde tijd al ingeleverd."))

    fouten = [c for c in controles if c.uitkomst == FOUT]
    twijfels = [c for c in controles if c.uitkomst == TWIJFEL]
    if fouten:
        status, reden = AFGEKEURD, " ".join(c.tekst for c in fouten)
    elif twijfels:
        status, reden = TWIJFEL, " ".join(c.tekst for c in twijfels)
    elif not regels.automatisch:
        status, reden = TWIJFEL, "Alles klopt; staff keurt goed."
    else:
        status, reden = GOEDGEKEURD, controles[0].tekst
    return DropBesluit(status, items, moment, lezing.rsn, tuple(controles), reden[:300])


# ---------------------------------------------------------------------------
# Telling en prijzen
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Inlevering:
    """Een goedgekeurde inzending. `sleutel` = lid-ID (alts tellen samen) of 'rsn:<naam>'."""
    sleutel: str
    naam: str
    items: tuple[tuple[str, int], ...]
    moment: datetime


@dataclass(frozen=True)
class SpelerStand:
    sleutel: str
    naam: str
    items: int
    waarde: int
    laatste: datetime
    item_namen: tuple[str, ...] = ()
    zonder_prijs: int = 0               # items waarvan de GE-waarde ontbreekt


def stand(inleveringen: Iterable[Inlevering], waarden: Mapping[str, int]) -> list[SpelerStand]:
    """Per speler aantal items en totale waarde, gesorteerd zoals de hoofdprijs telt:
    meeste items, dan laagste waarde, dan wie zijn laatste item het eerst had."""
    per: dict[str, dict] = {}
    # Wie voor én na het koppelen inleverde, heeft twee sleutels maar dezelfde naam: dat is één speler.
    op_naam: dict[str, str] = {}
    for inl in inleveringen:
        sleutel = op_naam.setdefault(normaliseer_rsn(inl.naam) or inl.sleutel, inl.sleutel)
        s = per.setdefault(sleutel, {"naam": inl.naam, "items": 0, "waarde": 0, "laatste": inl.moment,
                                         "namen": [], "zonder": 0})
        for naam, aantal in inl.items:
            prijs = waarden.get(naam.lower())
            s["items"] += aantal
            s["waarde"] += (prijs or 0) * aantal
            s["zonder"] += 0 if prijs else aantal
            s["namen"].extend([naam] * aantal)
        s["laatste"] = max(s["laatste"], inl.moment)
    regels = [SpelerStand(k, v["naam"], v["items"], v["waarde"], v["laatste"], tuple(v["namen"]), v["zonder"])
              for k, v in per.items() if v["items"] > 0]
    return sorted(regels, key=lambda r: (-r.items, r.waarde, r.laatste, r.naam.lower()))


def verdeel_pot(regels: Sequence[SpelerStand], pot: int, afronding: int = 10_000) -> dict[str, int]:
    """pot × eigen items ÷ alle items, naar beneden afgerond (nooit meer dan de pot)."""
    totaal = sum(r.items for r in regels)
    if pot <= 0 or totaal <= 0:
        return {r.sleutel: 0 for r in regels}
    stap = max(1, afronding)
    return {r.sleutel: (pot * r.items // totaal) // stap * stap for r in regels}


@dataclass(frozen=True)
class Uitslag:
    regels: tuple[SpelerStand, ...]
    pot_delen: Mapping[str, int]
    hoofdprijs: SpelerStand | None
    hoofdprijs_uitleg: str
    totaal_items: int
    rest_gp: int
    zonder_prijs: bool = False

    def prijs_van(self, sleutel: str, hoofdprijs_gp: int) -> int:
        extra = hoofdprijs_gp if self.hoofdprijs is not None and self.hoofdprijs.sleutel == sleutel else 0
        return self.pot_delen.get(sleutel, 0) + extra


def kies_hoofdprijs(regels: Sequence[SpelerStand]) -> tuple[SpelerStand | None, str]:
    """Meeste items; gelijkspel → laagste totale waarde; dan wie zijn laatste item het eerst had."""
    if not regels:
        return None, ""
    winnaar = regels[0]  # stand() sorteert al in deze volgorde
    gelijk = [r for r in regels if r.items == winnaar.items]
    if len(gelijk) == 1:
        return winnaar, f"meeste items ({winnaar.items})"
    if any(r.zonder_prijs for r in gelijk):
        return winnaar, (f"gelijkspel op {winnaar.items} items; van een item ontbreekt de GE-waarde, "
                         "staff controleert de hoofdprijs")
    zelfde_waarde = [r for r in gelijk if r.waarde == winnaar.waarde]
    if len(zelfde_waarde) == 1:
        tweede = gelijk[1]
        return winnaar, (f"gelijkspel op {winnaar.items} items; laagste waarde "
                         f"({gp_tekst(winnaar.waarde)} tegen {gp_tekst(tweede.waarde)})")
    return winnaar, (f"gelijkspel op {winnaar.items} items én dezelfde waarde; "
                     "wie zijn laatste item het eerst had")


def bereken_uitslag(regels: Sequence[SpelerStand], r: DropRegels) -> Uitslag:
    delen = verdeel_pot(regels, r.pot_gp, r.afronding_gp)
    winnaar, uitleg = kies_hoofdprijs(regels) if r.hoofdprijs_gp > 0 else (None, "")
    totaal = sum(x.items for x in regels)
    rest = r.pot_gp - sum(delen.values()) if totaal else r.pot_gp
    return Uitslag(tuple(regels), delen, winnaar, uitleg, totaal, rest, any(x.zonder_prijs for x in regels))


# ---------------------------------------------------------------------------
# Teksten
# ---------------------------------------------------------------------------

def gp_tekst(gp: int) -> str:
    """20_000_000 → '20m', 3_330_000 → '3,33m', 450_000 → '450k', 1_500 → '1,5k', 800 → '800 gp'."""
    gp = int(gp)
    if abs(gp) >= 1_000_000:
        getal = f"{gp / 1_000_000:.2f}".rstrip("0").rstrip(".")
        return f"{getal.replace('.', ',')}m"
    if abs(gp) >= 1_000:
        getal = f"{gp / 1_000:.1f}".rstrip("0").rstrip(".")
        return f"{getal.replace('.', ',')}k"
    return f"{gp} gp"


MEDAILLE = {1: "🥇", 2: "🥈", 3: "🥉"}


def stand_regels(regels: Sequence[SpelerStand], max_regels: int = 15) -> str:
    """'🥇 **Henkie** · 3 items · 2,41m' per speler."""
    if not regels:
        return "Nog geen goedgekeurde drops. Wie pakt de eerste?"
    uit = []
    for i, r in enumerate(regels[:max_regels], 1):
        plek = MEDAILLE.get(i, f"{i}.")
        items = "1 item" if r.items == 1 else f"{r.items} items"
        waarde = gp_tekst(r.waarde) + ("*" if r.zonder_prijs else "")
        uit.append(f"{plek} **{r.naam}** · {items} · {waarde}")
    if len(regels) > max_regels:
        uit.append(f"… en nog {len(regels) - max_regels} speler(s)")
    return "\n".join(uit)


def prijzen_regels(u: Uitslag, r: DropRegels, max_regels: int = 15) -> str:
    """Wie wat krijgt: potdeel per speler en de hoofdprijs (de volledige lijst staat in het dashboard)."""
    if not u.regels:
        return "Er zijn geen drops ingeleverd. De pot blijft staan."
    regels = []
    for s in u.regels[:max_regels]:
        deel = u.pot_delen.get(s.sleutel, 0)
        extra = (f" + {gp_tekst(r.hoofdprijs_gp)} hoofdprijs 👑"
                 if u.hoofdprijs is not None and u.hoofdprijs.sleutel == s.sleutel else "")
        aandeel = f"{s.items}/{u.totaal_items}"
        regels.append(f"**{s.naam}**: {gp_tekst(deel)} ({aandeel}){extra}")
    if len(u.regels) > max_regels:
        rest = u.regels[max_regels:]
        samen = sum(u.pot_delen.get(s.sleutel, 0) for s in rest)
        regels.append(f"… en nog {len(rest)} speler(s), samen {gp_tekst(samen)}")
    return "\n".join(regels)


def stand_sleutel(inleveringen: Iterable[Inlevering]) -> str:
    """Verandert alleen als er iets aan de telling verandert (dan pas het bericht bewerken)."""
    delen = sorted(f"{i.sleutel}:{i.naam}:{','.join(f'{n}x{a}' for n, a in i.items)}" for i in inleveringen)
    return "|".join(delen)


def uitslag_json(u: Uitslag, r: DropRegels, waarden: Mapping[str, int]) -> dict:
    """Voor `events.uitslag`: wat het dashboard toont en wat later niet meer mag verschuiven."""
    return {
        "regels": [{"sleutel": s.sleutel, "naam": s.naam, "items": s.items, "waarde": s.waarde,
                    "item_namen": list(s.item_namen), "pot": u.pot_delen.get(s.sleutel, 0),
                    "prijs": u.prijs_van(s.sleutel, r.hoofdprijs_gp)} for s in u.regels],
        "hoofdprijs": u.hoofdprijs.sleutel if u.hoofdprijs else None,
        "hoofdprijs_uitleg": u.hoofdprijs_uitleg,
        "totaal_items": u.totaal_items,
        "rest_gp": u.rest_gp,
        "pot_gp": r.pot_gp,
        "hoofdprijs_gp": r.hoofdprijs_gp,
        "waarden": dict(waarden),
    }


def live_json(regels: Sequence[SpelerStand], eind: bool = False) -> dict:
    """Voor `events.live_stand` (dashboard): naam, items en waarde per speler."""
    return {"regels": [{"positie": i, "rsn": r.naam, "items": r.items, "waarde": r.waarde}
                       for i, r in enumerate(regels, 1)],
            "deelnemers": len(regels), "eind": eind, "soort": "drop"}


PLACEHOLDERS = ("titel", "datum", "start", "einde", "inleveren_tot", "pot", "hoofdprijs", "wachtwoord", "kanaal")
DAGEN = ("maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag")
MAANDEN = ("januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober",
           "november", "december")


def tekst_waarden(titel: str, start: datetime, eind: datetime, r: DropRegels, wachtwoord: str,
                  kanaal_id: str | int | None, tz: str = "Europe/Amsterdam") -> dict[str, str]:
    """Waarden voor de placeholders in het startbericht en het eisenbericht (Nederlandse tijd)."""
    zone = ZoneInfo(tz)
    s, e, tot = start.astimezone(zone), eind.astimezone(zone), inlever_einde(eind, r).astimezone(zone)

    def dag(m: datetime) -> str:
        return f"{DAGEN[m.weekday()]} {m.day} {MAANDEN[m.month - 1]}"

    def klok(m: datetime) -> str:
        # Valt het op een andere dag dan de start (bv. een event van 24 uur), dan met de datum erbij.
        return f"{m:%H:%M}" if m.date() == s.date() else f"{dag(m)} {m:%H:%M}"

    return {
        "titel": titel,
        "datum": dag(s),
        "start": f"{s:%H:%M}",
        "einde": klok(e),
        "inleveren_tot": klok(tot),
        "pot": gp_tekst(r.pot_gp),
        "hoofdprijs": gp_tekst(r.hoofdprijs_gp),
        "wachtwoord": wachtwoord,
        "kanaal": f"<#{kanaal_id}>" if kanaal_id else "dit kanaal",
    }


def herinnering_tekst(w: Mapping[str, str], minuten: int) -> str:
    """Eén bericht ruim voor de start (standaard een uur), zonder wachtwoord."""
    wanneer = "over een uur" if minuten == 60 else f"over {minuten} minuten"
    return (f"⏰ **{w['titel']}** begint {wanneer}: van **{w['start']} tot {w['einde']}**. "
            f"Zet de Clan Events-plugin vast klaar. Het wachtwoord en de uitleg volgen om {w['start']} hier.")


def einde_tekst(w: Mapping[str, str], marge_minuten: int) -> str:
    """Op de eindtijd. Inleveren kan nog even; de uitslag volgt als alles is nagekeken."""
    if marge_minuten > 0:
        return (f"🏁 **{w['titel']}** is voorbij! Drops van vóór {w['einde']} kun je nog tot "
                f"**{w['inleveren_tot']}** inleveren. Daarna volgt de uitslag.")
    return f"🏁 **{w['titel']}** is voorbij! De uitslag volgt zodra alle screenshots zijn nagekeken."


def agenda_omschrijving(w: Mapping[str, str], r: DropRegels) -> str:
    """Tekst voor het Discord-agenda-item (max. 1000 tekens)."""
    prijzen = [f"Prijzenpot {w['pot']}"] if r.pot_gp else []
    if r.hoofdprijs_gp:
        prijzen.append(f"hoofdprijs {w['hoofdprijs']} voor de meeste items")
    prijs_tekst = ", ".join(prijzen)
    prijs = f" {prijs_tekst[0].upper()}{prijs_tekst[1:]}." if prijzen else ""
    return (f"{w['datum']} van {w['start']} tot {w['einde']}. Pak zoveel mogelijk items en lever je screenshots in "
            f"bij {w['kanaal']}.{prijs} Gebruik de Clan Events-plugin; het wachtwoord komt bij de start.")[:1000]
