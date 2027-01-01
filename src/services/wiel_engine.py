"""Wheel of Pets: alle regels. Puur en deterministisch (op het lot na), zonder Discord of netwerk.

Per categorie staat er één pet op het wiel. Wie die pet pakt en een screenshot inlevert, wint; daarna
draait dat wiel opnieuw. Op een vaste datum draaien alle wielen opnieuw, met vooraf een aankondiging.
"""

from __future__ import annotations

import calendar
import html
import json
import re
import secrets
from collections.abc import Callable, Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from src.services.osrs import normaliseer_rsn

GOEDGEKEURD = "goedgekeurd"
TWIJFEL = "twijfel"
AFGEKEURD = "afgekeurd"

DREMPEL = 0.8
BEWIJS_MET_NAAM = ("clanbericht", "collection_log", "untradeable")
MAX_ROL_HISTORIE = 3  # zoveel laatst gerolde pets per categorie komen niet meteen terug


@dataclass(frozen=True)
class Pet:
    naam: str
    categorie: str
    actief: bool = True


WINNAAR_BERICHT = ("🎉 Gefeliciteerd {winnaar}! Je hebt **{pet}** gepakt en wint **{prijs}**.\n"
                   "Je prijs kun je ophalen bij {general}.")


@dataclass(frozen=True)
class WielConfig:
    elke_maanden: int = 1                 # 0 = niet vanzelf opnieuw draaien
    aankondig_dagen: int = 7              # 0 = geen aankondiging vooraf
    prijs: str = "5.000.000 gp"
    rol_id: int | None = None             # Discord-rol voor de laatste PvM-winnaar
    rol_id_skilling: int | None = None    # idem Skilling; leeg = dezelfde rol als PvM
    bericht: str = WINNAAR_BERICHT        # aan de winnaar; {winnaar} {pet} {prijs} {general}

    def rol_voor(self, categorie: str) -> int | None:
        return (self.rol_id_skilling if categorie == "Skilling" else None) or self.rol_id


def config_uit_json(waarde: Any) -> WielConfig:
    d = waarde if isinstance(waarde, Mapping) else {}

    def getal(sleutel: str, standaard: int, hoogste: int) -> int:
        try:
            return min(hoogste, max(0, int(d.get(sleutel, standaard))))
        except (TypeError, ValueError):
            return standaard

    def rol(sleutel: str) -> int | None:
        tekst = str(d.get(sleutel) or "")
        return int(tekst) if tekst.isdigit() else None

    prijs = d.get("prijs")
    return WielConfig(
        elke_maanden=getal("elke_maanden", 1, 12),
        aankondig_dagen=getal("aankondig_dagen", 7, 28),
        prijs=str(prijs).strip()[:100] if isinstance(prijs, str) else WielConfig.prijs,
        rol_id=rol("rol_id"),
        rol_id_skilling=rol("rol_id_skilling"),
        bericht=str(d.get("bericht") or "").strip()[:1000] or WINNAAR_BERICHT,
    )


# ------------------------------------------------------------------ namen
def sleutel(naam: str) -> str:
    """'Pet Snakeling (green)' en 'pet snakeling' zijn dezelfde pet."""
    kaal = re.sub(r"\s*\([^)]*\)\s*$", "", (naam or "").replace("\u2019", "'"))
    return re.sub(r"[^a-z0-9]+", "", kaal.lower())


def zoek_pet(naam: str, namen: Iterable[str]) -> str | None:
    """De pet uit `namen` die met `naam` bedoeld wordt; 'Pet ' mag ontbreken."""
    doel = sleutel(naam)
    if not doel:
        return None
    for kandidaat in namen:
        if sleutel(kandidaat) in (doel, f"pet{doel}") or doel == f"pet{sleutel(kandidaat)}":
            return kandidaat
    return None


def zoek_keuzes(zoek: str, namen: Sequence[str], bronnen: Mapping[str, str]) -> list[str]:
    """Pets bij wat iemand typt, op petnaam of bron (bv. 'king black dragon'). Begint ermee = eerst."""
    q = sleutel(zoek)

    def rang(naam: str) -> int | None:
        kaal, bron = sleutel(naam), bronnen.get(naam, "")
        if kaal.startswith(q) or kaal.startswith(f"pet{q}"):
            return 0
        if q in kaal:
            return 1
        return 2 if q in sleutel(bron) else None

    gerangd = [(r, n.lower(), n) for n in namen if (r := rang(n)) is not None]
    return [n for _, _, n in sorted(gerangd)]


# ------------------------------------------------------------------ loten
def categorieen(pets: Sequence[Pet], volgorde: Sequence[str] = ()) -> list[str]:
    """Categorieën met minstens één actieve pet, in de vaste volgorde."""
    aanwezig = {p.categorie for p in pets if p.actief}
    return [c for c in volgorde if c in aanwezig] + sorted(aanwezig - set(volgorde))


def wielnamen(pets: Sequence[Pet], categorie: str) -> list[str]:
    return sorted((p.naam for p in pets if p.actief and p.categorie == categorie), key=str.lower)


def kies_pet(namen: Sequence[str], eerder: Sequence[str] = ()) -> str:
    """Loot een pet. `eerder` = laatst gerolde pets, nieuwste eerst: die slaan we over zolang er keus is."""
    if not namen:
        raise ValueError("Geen pets in deze categorie")
    weg = list(eerder[:MAX_ROL_HISTORIE])
    while weg:
        keus = [n for n in namen if n not in weg]
        if keus:
            return secrets.choice(keus)
        weg.pop()
    return secrets.choice(list(namen))


# ------------------------------------------------------------------ planning
def plus_maanden(moment: datetime, maanden: int, tijdzone: str = "Europe/Amsterdam") -> datetime:
    """Zelfde dag en kloktijd, `maanden` later (31 januari + 1 = eind februari)."""
    lokaal = moment.astimezone(ZoneInfo(tijdzone))
    totaal = lokaal.month - 1 + maanden
    jaar, maand = lokaal.year + totaal // 12, totaal % 12 + 1
    dag = min(lokaal.day, calendar.monthrange(jaar, maand)[1])
    return lokaal.replace(year=jaar, month=maand, day=dag).astimezone(timezone.utc)


def uiterlijk(gestart: datetime, maanden: int, tijdzone: str = "Europe/Amsterdam") -> datetime | None:
    """Wanneer een wiel vanzelf doordraait als de pet niet gehaald is: `maanden` later om 20:00."""
    if maanden <= 0:
        return None
    lokaal = plus_maanden(gestart, maanden, tijdzone).astimezone(ZoneInfo(tijdzone))
    return lokaal.replace(hour=20, minute=0, second=0, microsecond=0).astimezone(timezone.utc)


def aankondigen_nu(nu: datetime, volgende: datetime | None, dagen: int) -> bool:
    return volgende is not None and dagen > 0 and volgende - timedelta(days=dagen) <= nu < volgende


# ------------------------------------------------------------------ screenshots
def pet_prompt(namen: Sequence[str]) -> str:
    lijst = "\n".join(f"- {n}" for n in namen)
    return (
        "Je controleert inzendingen voor 'Wheel of Pets' van een Old School RuneScape-clan. Spelers sturen een "
        "screenshot als bewijs dat ze een pet hebben gekregen. Lees alleen wat er echt staat; gok niets.\n\n"
        "Bewijs met naam: een chatregel 'New item added to your collection log: <pet>', 'Untradeable drop: <pet>', "
        "een clanbericht '<speler> has a funny feeling like ... followed: <pet> at ...', '<speler> has a funny "
        "feeling like ... backpack: <pet> ...', '<speler> feels like ... acquired something special: <pet>' of "
        "'<speler> received a new collection log item: <pet>'.\n"
        "Bewijs zonder naam: 'You have a funny feeling like you're being followed', '... you would have been "
        "followed' (dubbele pet) of 'You feel something weird sneaking into your backpack'.\n\n"
        f"Pets die nu op het wiel staan:\n{lijst}\n\n"
        "Antwoord uitsluitend met JSON in deze vorm:\n"
        '{"pet": "<petnaam zoals die bij het bewijs in de tekst staat, of leeg>", '
        '"pet_in_beeld": "<petnaam als je de pet zelf als volger ziet, of leeg>", '
        '"bewijs": "<clanbericht | collection_log | untradeable | volger_melding | geen>", '
        '"rsn": "<speler die de pet kreeg: uit het clanbericht, anders de naam in de chatbalk, of leeg>", '
        '"datum": "<JJJJ-MM-DD als er een datum in beeld staat, anders leeg>", '
        '"lijkt_bewerkt": <true als de screenshot bewerkt of in elkaar geplakt lijkt>, '
        '"zekerheid": <0 tot 1>, "uitleg": "<één korte zin in het Nederlands>"}'
    )


@dataclass(frozen=True)
class PetLezing:
    pet: str = ""
    pet_in_beeld: str = ""
    bewijs: str = "geen"
    rsn: str = ""
    datum: str = ""
    lijkt_bewerkt: bool = False
    zekerheid: float = 0.0
    uitleg: str = ""


def lees_pet_antwoord(tekst: str | None) -> PetLezing | None:
    blok = re.search(r"\{.*\}", tekst or "", re.S)
    if not blok:
        return None
    try:
        data = json.loads(blok.group(0))
    except ValueError:
        return None
    if not isinstance(data, Mapping):
        return None

    def veld(naam: str, lengte: int = 120) -> str:
        w = data.get(naam)
        return str(w).strip()[:lengte] if w not in (None, False) else ""

    try:
        zekerheid = min(1.0, max(0.0, float(data.get("zekerheid") or 0)))
    except (TypeError, ValueError):
        zekerheid = 0.0
    bewijs = veld("bewijs", 30).lower()
    return PetLezing(
        pet=veld("pet"), pet_in_beeld=veld("pet_in_beeld"),
        bewijs=bewijs if bewijs in ("clanbericht", "collection_log", "untradeable", "volger_melding") else "geen",
        rsn=veld("rsn", 40), datum=veld("datum", 20), lijkt_bewerkt=data.get("lijkt_bewerkt") is True,
        zekerheid=zekerheid, uitleg=veld("uitleg", 200),
    )


@dataclass(frozen=True)
class OpHetWiel:
    ronde_id: str
    categorie: str
    pet: str
    gestart_op: datetime


@dataclass(frozen=True)
class PetBesluit:
    status: str
    reden: str
    ronde: OpHetWiel | None = None


def beslis(lezing: PetLezing | None, wiel: Sequence[OpHetWiel], lid_rsns: Collection[str]) -> PetBesluit:
    """Goed = petnaam zwart op wit, de pet staat op het wiel en de RSN is van de inzender.

    Een pet zonder naam in beeld (dubbele pet, alleen 'funny feeling') kan de bot niet nagaan: dan kiest staff.
    """
    if lezing is None:
        return PetBesluit(TWIJFEL, "De screenshot kon niet automatisch gelezen worden.")
    per_pet = {r.pet: r for r in wiel}
    genoemd = zoek_pet(lezing.pet, per_pet)
    gezien = zoek_pet(lezing.pet_in_beeld, per_pet)
    ronde = per_pet.get(genoemd or gezien or "")
    if lezing.bewijs == "geen" and not lezing.pet:
        if ronde is not None:
            return PetBesluit(TWIJFEL, f"{ronde.pet} is te zien, maar geen melding dat je hem net kreeg.", ronde)
        return PetBesluit(AFGEKEURD, "Ik zie geen pet-melding op deze screenshot.")
    if lezing.pet and genoemd is None:
        return PetBesluit(AFGEKEURD, f"{lezing.pet} staat nu niet op het wiel.")
    if ronde is None:
        return PetBesluit(TWIJFEL, "Er is een pet-melding zonder naam, dus staff kijkt welke pet het is.")
    try:
        datum = datetime.strptime(lezing.datum, "%Y-%m-%d").date() if lezing.datum else None
    except ValueError:
        datum = None
    if datum and datum < ronde.gestart_op.date():
        return PetBesluit(AFGEKEURD, f"De screenshot is van vóór {ronde.pet} op het wiel kwam.", ronde)
    if lezing.lijkt_bewerkt:
        return PetBesluit(TWIJFEL, "De screenshot lijkt bewerkt.", ronde)
    if genoemd is None or lezing.bewijs not in BEWIJS_MET_NAAM:
        return PetBesluit(TWIJFEL, f"Geen melding met de naam erin; het lijkt om {ronde.pet} te gaan.", ronde)
    rsns = {normaliseer_rsn(r) for r in lid_rsns}
    if not rsns:
        return PetBesluit(TWIJFEL, "Je Discord is nog niet aan een RSN gekoppeld (/koppel).", ronde)
    if not lezing.rsn:
        return PetBesluit(TWIJFEL, "Ik zie geen RSN op de screenshot.", ronde)
    if normaliseer_rsn(lezing.rsn) not in rsns:
        return PetBesluit(TWIJFEL, f"De screenshot lijkt van {lezing.rsn}, niet van jouw account.", ronde)
    if lezing.zekerheid < DREMPEL:
        return PetBesluit(TWIJFEL, "De screenshot is niet goed genoeg leesbaar.", ronde)
    if datum is None:  # een oude screenshot is zonder datum niet te herkennen
        return PetBesluit(TWIJFEL, f"Ik denk dat dit goed is ({ronde.pet}), check de datum: die zie ik niet.", ronde)
    return PetBesluit(GOEDGEKEURD, f"{ronde.pet} herkend.", ronde)


# ------------------------------------------------------------------ leaderboard
@dataclass(frozen=True)
class Jager:
    naam: str
    aantal: int
    pets: tuple[str, ...]  # in de volgorde waarin ze gepakt zijn
    laatste: datetime


def leaderboard(wins: Iterable[tuple[str, str, str, datetime]]) -> list[Jager]:
    """`wins`: (speler-sleutel, naam, pet, moment). Meeste pets eerst; gelijk = wie het eerst zover was."""
    per: dict[str, Jager] = {}
    for speler, naam, pet, moment in sorted(wins, key=lambda w: w[3]):
        oud = per.get(speler)
        per[speler] = Jager(naam, (oud.aantal if oud else 0) + 1, (*(oud.pets if oud else ()), pet), moment)
    return sorted(per.values(), key=lambda j: (-j.aantal, j.laatste))


def jagers_uit(winsten: Sequence[Mapping[str, Any]], namen: Mapping[str, str],
               opmaak: Callable[[str], str] = str) -> list[Jager]:
    """Van winst-rijen naar de stand; `namen`: member_id -> hoofd-RSN."""
    return leaderboard(
        (str(w.get("member_id") or w.get("discord_id") or w.get("rsn")),
         opmaak(namen.get(str(w.get("member_id"))) or w.get("rsn") or w.get("naam") or "Onbekend"),
         str(w.get("pet") or "?"), datetime.fromisoformat(str(w["gewonnen_op"]).replace("Z", "+00:00")))
        for w in winsten)


def leaderboard_regels(jagers: Sequence[Jager], hoeveel: int = 10) -> str:
    if not jagers:
        return "Nog niemand. Wie pakt de eerste?"
    plek = {0: "🥇", 1: "🥈", 2: "🥉"}
    regels = (f"{plek.get(i, f'{i + 1}.')} **{j.naam}**: {j.aantal} pet{'s' if j.aantal != 1 else ''} "
              f"({', '.join(j.pets)})" for i, j in enumerate(jagers[:hoeveel]))
    uit = ""
    for regel in regels:  # een embed-veld is maximaal 1024 tekens: alleen hele regels
        if len(uit) + len(regel) + 1 > 1024:
            break
        uit += f"{regel}\n"
    return uit.rstrip("\n")


# ------------------------------------------------------------------ nieuwe pets van de wiki
def pets_uit_wiki(pagina: str) -> list[str]:
    """Petnamen uit de HTML van de wiki-pagina 'Pets/Collection log': de eerste itemlink per tabelrij."""
    namen: list[str] = []
    for rij in re.findall(r"<tr[^>]*>(.*?)</tr>", pagina or "", re.S):
        for titel in re.findall(r'<a [^>]*title="([^"]+)"', rij):
            naam = html.unescape(titel).strip()
            if ":" in naam:  # bestanden en categorieën
                continue
            if naam not in namen:
                namen.append(naam)
            break
    return namen


def nieuwe_pets(wiki: Sequence[str], bekend: Sequence[str]) -> list[str]:
    """Namen die erbij zijn gekomen. Leeg als de pagina er niet uitziet zoals verwacht (liever niets dan onzin)."""
    gevonden = sum(1 for b in bekend if zoek_pet(b, wiki))
    if not bekend or gevonden < 0.9 * len(bekend):
        return []
    nieuw = [w for w in wiki if not zoek_pet(w, bekend)]
    return nieuw if len(nieuw) <= 8 else []
