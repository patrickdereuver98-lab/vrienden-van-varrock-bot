"""Voorbeelden en lessen voor Gemini ("trainen" met eigen templates). Puur.

Dit is geen echte modeltraining: staff bewaart in `ai_voorbeelden` hoe een goed bericht eruitziet
(of wat bij screenshotherkenning wel en niet goed is). De bot zet de passendste voorbeelden als
few-shot onder de opdracht. Correcties van staff op een AI-concept worden vanzelf een voorbeeld.

Keuze: eerst voorbeelden voor precies dit event-type, dan algemene; binnen een groep de nieuwste.
Een correctie of staffbesluit weegt even zwaar als een handmatig voorbeeld.
Bij teksten gaan ze allemaal mee (tot de grenzen hieronder), zodat Gemini van een hele stapel oude
aankondigingen leert. Het AI-budget telt aanroepen, dus meer voorbeelden kosten geen extra budget.
"""

from __future__ import annotations

import re

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

MAX_TEKST = 60       # voorbeelden per tekstopdracht
MAX_TEKENS_TEKST = 1900    # per voorbeeldbericht (= de grens in de database)
MAX_TEKENS_TOTAAL = 50_000  # alle voorbeelden samen, ruim 12.000 tokens
MAX_HERKENNING = 8   # lessen per screenshot
MAX_TEKENS_PER = 900  # situatie en lessen
LOS_BERICHT = ("poll: ", "los bericht: ")  # begin van `situatie`, gezet door dashboard/src/lib/acties-berichten.ts
HERKENNING = frozenset({"bingo", "drop_event"})


@dataclass(frozen=True)
class Voorbeeld:
    soort: str
    tekst: str
    event_type: str | None = None
    situatie: str | None = None
    oordeel: str | None = None  # 'goed' / 'fout', alleen bij herkenning
    created_at: str = ""


def voorbeeld_uit_rij(rij: Mapping[str, Any]) -> Voorbeeld | None:
    tekst = str(rij.get("tekst") or "").strip()
    soort = str(rij.get("soort") or "").strip()
    if not tekst or not soort or rij.get("actief") is False:
        return None
    return Voorbeeld(soort=soort, tekst=tekst, event_type=rij.get("event_type") or None,
                     situatie=(str(rij.get("situatie") or "").strip() or None),
                     oordeel=rij.get("oordeel") or None, created_at=str(rij.get("created_at") or ""))


def kies(voorbeelden: Iterable[Voorbeeld], soort: str, event_type: str | None = None,
         maximum: int = MAX_TEKST, alle_types: bool = False) -> list[Voorbeeld]:
    """De passendste voorbeelden: eerst dit event-type, dan algemene (leeg type); nieuwste eerst.

    Voorbeelden voor een ánder event-type vallen af, tenzij `alle_types`: dan komen ze achteraan
    (losse berichten: de schrijfstijl is hetzelfde, ook als het event een andere soort is). Correcties op
    losse berichten en polls gelden ook alleen daar: een poll is geen voorbeeld voor een BOTW-aankondiging.
    """
    passend = [v for v in voorbeelden
               if v.soort == soort and (alle_types or (
                   (v.event_type is None or v.event_type == event_type)
                   and not (v.situatie or "").startswith(LOS_BERICHT)))]
    passend.sort(key=lambda v: v.created_at, reverse=True)
    # Stabiel: eigen type, dan algemeen, dan de rest.
    passend.sort(key=lambda v: 1 if v.event_type is None else 0 if v.event_type == event_type else 2)
    return passend[:maximum]


def _kort(tekst: str, maximum: int = MAX_TEKENS_PER) -> str:
    tekst = tekst.strip()
    return tekst if len(tekst) <= maximum else tekst[:maximum].rstrip() + "…"


def tekst_blok(voorbeelden: Sequence[Voorbeeld]) -> str | None:
    """Few-shot voor een tekstopdracht. None als er geen voorbeelden zijn."""
    if not voorbeelden:
        return None
    delen = ["Zo schrijven wij zulke berichten. Schrijf het nieuwe bericht in dezelfde stijl: neem de toon, "
             "aanhef, opbouw, lengte en het gebruik van emoji over. Voor die punten gaan de voorbeelden vóór "
             "de algemene stijlregels en het gevraagde aantal zinnen (maximaal 1500 tekens).\n"
             "Kopieer ze niet letterlijk en neem geen namen, getallen, datums of prijzen uit de voorbeelden "
             "over: feiten komen alleen uit de opdracht. Weet je iets niet, laat dat onderdeel dan weg.\n"
             "Gewone emoji mag je vrij gebruiken. Server-emoji (<:naam:cijfers>) alleen als ze in een "
             "voorbeeld staan, en dan letterlijk overgenomen:"]
    totaal = 0
    for i, v in enumerate(voorbeelden, 1):
        tekst = _kort(v.tekst, MAX_TEKENS_TEKST)
        totaal += len(tekst)
        if totaal > MAX_TEKENS_TOTAAL:
            break
        kop = f"Voorbeeld {i}" + (f" (wens: {_kort(v.situatie)[:200]})" if v.situatie else "")
        delen.append(f"--- {kop} ---\n{tekst}")
    delen.append("--- einde voorbeelden ---")
    return "\n".join(delen)


def herkenning_blok(voorbeelden: Sequence[Voorbeeld]) -> str | None:
    """Lessen van staff voor screenshotherkenning. None als er geen zijn.

    De lessen sturen alleen wat Gemini ziet en invult; de beslissing blijft bij de engine.
    """
    if not voorbeelden:
        return None
    regels = ["Lessen van de staff uit eerdere screenshots (houd hier rekening mee bij het lezen; "
              "verander het gevraagde JSON-formaat niet):"]
    for v in voorbeelden:
        label = {"goed": "Wél goed", "fout": "Níet goed"}.get(v.oordeel or "", "Let op")
        situatie = f" Situatie: {_kort(v.situatie)[:300]}." if v.situatie else ""
        regels.append(f"- {label}:{situatie} {_kort(v.tekst)[:400]}")
    regels.append("Antwoord daarna gewoon in het gevraagde JSON-formaat, zonder extra tekst.")
    return "\n".join(regels)


def blok_voor(voorbeelden: Iterable[Voorbeeld], soort: str, event_type: str | None = None) -> str | None:
    """Het juiste blok (tekst of herkenning) voor deze AI-functie, of None."""
    if soort in HERKENNING:
        return herkenning_blok(kies(voorbeelden, soort, event_type, MAX_HERKENNING))
    return tekst_blok(kies(voorbeelden, soort, event_type, MAX_TEKST))



_PING = re.compile(r"@(?:everyone|here)\b|<@[!&]?\d+>")


def nieuwe_aankondigingen(teksten: Sequence[str], bestaand: Sequence[str], minimum: int = 120) -> list[str]:
    """Uit een ingelezen kanaal: alleen echte berichten (niet te kort), zonder dubbele of al bewaarde."""
    sleutel = lambda t: " ".join(t.lower().split())  # noqa: E731
    gezien = {sleutel(t) for t in bestaand}
    uit: list[str] = []
    for t in (_PING.sub("", t).strip() for t in teksten):
        if minimum <= len(t) <= 1900 and sleutel(t) not in gezien:
            gezien.add(sleutel(t))
            uit.append(t)
    return uit
