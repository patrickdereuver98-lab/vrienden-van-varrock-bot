"""Voorbeelden en lessen voor Gemini ("trainen" met eigen templates). Puur.

Dit is geen echte modeltraining: staff bewaart in `ai_voorbeelden` hoe een goed bericht eruitziet
(of wat bij screenshotherkenning wel en niet goed is). De bot zet de passendste voorbeelden als
few-shot onder de opdracht. Correcties van staff op een AI-concept worden vanzelf een voorbeeld.

Keuze: eerst voorbeelden voor precies dit event-type, dan algemene; binnen een groep de nieuwste.
Een correctie of staffbesluit weegt even zwaar als een handmatig voorbeeld.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

MAX_TEKST = 5        # voorbeelden per tekstopdracht (houdt de prompt kort)
MAX_HERKENNING = 8   # lessen per screenshot
MAX_TEKENS_PER = 900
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
         maximum: int = MAX_TEKST) -> list[Voorbeeld]:
    """De passendste voorbeelden: eerst dit event-type, dan algemene (leeg type); nieuwste eerst.

    Voorbeelden voor een ánder event-type vallen af. Zonder event_type tellen alleen algemene.
    """
    passend = [v for v in voorbeelden if v.soort == soort and (v.event_type is None or v.event_type == event_type)]
    passend.sort(key=lambda v: v.created_at, reverse=True)
    passend.sort(key=lambda v: v.event_type is None)  # stabiel: eigen type vóór algemeen
    return passend[:maximum]


def _kort(tekst: str) -> str:
    tekst = tekst.strip()
    return tekst if len(tekst) <= MAX_TEKENS_PER else tekst[:MAX_TEKENS_PER].rstrip() + "…"


def tekst_blok(voorbeelden: Sequence[Voorbeeld]) -> str | None:
    """Few-shot voor een tekstopdracht. None als er geen voorbeelden zijn."""
    if not voorbeelden:
        return None
    delen = ["Zo schrijven wij zulke berichten. Neem de toon, lengte en opbouw over, maar kopieer ze niet "
             "letterlijk en neem geen namen, getallen of prijzen uit de voorbeelden over:"]
    for i, v in enumerate(voorbeelden, 1):
        kop = f"Voorbeeld {i}" + (f" (wens: {_kort(v.situatie)[:200]})" if v.situatie else "")
        delen.append(f"--- {kop} ---\n{_kort(v.tekst)}")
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

