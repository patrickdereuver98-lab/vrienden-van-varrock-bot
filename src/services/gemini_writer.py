"""Gemini-wrapper die alleen tekst schrijft op basis van aangeleverde feiten.

- Model: gemini-2.5-flash (instelbaar via GEMINI_MODEL).
- Expliciete timeout; bij fout, timeout of ontbrekende key valt de bot terug
  op een verzorgde standaardtekst.
- Logt alleen functie, model, status en lengte; nooit keys of ruwe prompts.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from typing import Any

from src.services.event_engine import Stand, formatteer_getal
from src.services.osrs import metric_label
from src.services.teksten import PER_KEY, vul_in

log = logging.getLogger(__name__)

STIJLGIDS = """Je schrijft Discord-berichten voor de Nederlandse OSRS-clan Vrienden van Varrock.
Toon: gezellig, warm, licht grappig, zoals een clanmaat die het écht leuk vindt voor je.
Schrijf in natuurlijk spreektaal-Nederlands. OSRS-termen (99, max, cape, grind, KC, XP, boss) mogen gewoon.
Regels:
- Gebruik ALLEEN de feiten en getallen die je krijgt. Verzin geen extra cijfers, ranks of gebeurtenissen.
- Geen AI-clichés zoals "in de wereld van", "een reis", "niet zomaar", "laten we", "het is geen geheim".
- Geen opsommingstekens tenzij uitdrukkelijk gevraagd. Geen kopjes.
- Maximaal 2 emoji's.
- Gebruik de Discord-mention letterlijk zoals aangeleverd (bijv. <@123>), anders de RSN.
- Geen aanhalingstekens rond het hele bericht.
"""


@dataclass(frozen=True)
class Feiten99:
    rsn: str
    mention: str | None
    skill: str
    aantal_99s: int


@dataclass(frozen=True)
class FeitenMax:
    rsn: str
    mention: str | None
    aantal_99s: int


@dataclass(frozen=True)
class FeitenStand:
    type: str        # BOTW / SOTW
    titel: str
    metric: str
    stand: Stand
    eindstand: bool
    tijd_over: str | None = None  # bv. "nog 3 dagen"


@dataclass(frozen=True)
class FeitenAankondiging:
    type: str        # BOTW / SOTW
    titel: str
    metric: str
    wens: str | None = None  # optionele wens van staff over toon of inhoud


def _wie(mention: str | None, rsn: str) -> str:
    return f"{mention} ({rsn})" if mention else rsn


def _eenheid(type_: str) -> str:
    return "kills" if type_ == "BOTW" else "XP"


def stand_tekst(f: FeitenStand, top: int = 10) -> str:
    """Deterministische weergave van de stand (gebruikt in embed én als AI-input)."""
    if not f.stand.regels:
        return "Nog niemand heeft voortgang geboekt."
    medailles = {1: "🥇", 2: "🥈", 3: "🥉"}
    regels = []
    for r in f.stand.regels[:top]:
        prefix = medailles.get(r.positie, f"{r.positie}.")
        regels.append(f"{prefix} {r.rsn} — {formatteer_getal(r.gained)} {_eenheid(f.type)}")
    return "\n".join(regels)


# ---------------------------------------------------------------------------
# Fallbacks (verzorgd, zonder AI)
# ---------------------------------------------------------------------------

def fallback_99(f: Feiten99, sjabloon: str | None = None) -> str:
    """Vaste felicitatie op basis van de (bewerkbare) tekst `felicitatie_99`."""
    return vul_in(sjabloon or PER_KEY["felicitatie_99"].standaard, {
        "wie": _wie(f.mention, f.rsn), "skill": metric_label(f.skill), "aantal_99s": f.aantal_99s,
    })


def fallback_max(f: FeitenMax, sjabloon: str | None = None) -> str:
    """Vaste felicitatie op basis van de (bewerkbare) tekst `felicitatie_max`."""
    return vul_in(sjabloon or PER_KEY["felicitatie_max"].standaard, {"wie": _wie(f.mention, f.rsn)})


def fallback_aankondiging(f: FeitenAankondiging) -> str:
    doel = metric_label(f.metric)
    if f.type == "BOTW":
        return f"Wie haalt de meeste **kills** op **{doel}**? Pak je gear en doe mee met {f.titel}!"
    return f"Wie pakt de meeste **XP** in **{doel}**? Doe mee met {f.titel} en grind er lekker op los!"


def fallback_stand(f: FeitenStand) -> str:
    doel = metric_label(f.metric)
    if f.eindstand:
        if f.stand.winnaars:
            namen = " en ".join(w.rsn for w in f.stand.winnaars)
            score = formatteer_getal(f.stand.winnaars[0].gained)
            return (f"{f.titel} zit erop! {namen} wint met {score} {_eenheid(f.type)} op {doel}. "
                    "Gz, en bedankt allemaal voor het meedoen!")
        return f"{f.titel} zit erop, maar er is helaas geen voortgang gemeten op {doel}."
    if f.stand.winnaars:
        leider = f.stand.winnaars[0]
        extra = f" ({f.tijd_over})" if f.tijd_over else ""
        return (f"Tussenstand {f.titel}{extra}: {leider.rsn} gaat aan kop met "
                f"{formatteer_getal(leider.gained)} {_eenheid(f.type)} op {doel}. Wie haalt 'm nog in?")
    return f"Tussenstand {f.titel}: nog geen voortgang gemeten op {doel}. Tijd om te beginnen!"


# ---------------------------------------------------------------------------
# Writer
# ---------------------------------------------------------------------------

class GeminiWriter:
    def __init__(self, api_key: str | None, model: str = "gemini-2.5-flash", timeout: float = 20.0,
                 client: Any | None = None) -> None:
        self.model = model
        self.timeout = timeout
        self._client = client
        if self._client is None and api_key:
            try:
                from google import genai
                self._client = genai.Client(api_key=api_key)
            except Exception as fout:  # pragma: no cover - afhankelijk van installatie
                log.warning("Gemini-client kon niet starten (%s); gebruik standaardteksten", type(fout).__name__)
                self._client = None

    @property
    def actief(self) -> bool:
        return self._client is not None

    async def _genereer(self, functie: str, opdracht: str, max_tokens: int) -> str | None:
        if self._client is None:
            log.info("AI %s: overgeslagen (geen key), fallback gebruikt", functie)
            return None
        try:
            from google.genai import types
            config = types.GenerateContentConfig(
                system_instruction=STIJLGIDS,
                temperature=0.9,
                max_output_tokens=max_tokens,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            )
            antwoord = await asyncio.wait_for(
                self._client.aio.models.generate_content(model=self.model, contents=opdracht, config=config),
                timeout=self.timeout,
            )
            tekst = (getattr(antwoord, "text", None) or "").strip()
            if not tekst:
                log.warning("AI %s model=%s status=leeg", functie, self.model)
                return None
            log.info("AI %s model=%s status=ok lengte=%d", functie, self.model, len(tekst))
            return tekst[:1900]
        except TimeoutError:
            log.warning("AI %s model=%s status=timeout", functie, self.model)
        except Exception as fout:
            log.warning("AI %s model=%s status=fout type=%s", functie, self.model, type(fout).__name__)
        return None

    async def schrijf_99(self, f: Feiten99, sjabloon: str | None = None, ai: bool = True) -> str:
        if not ai:
            return fallback_99(f, sjabloon)
        opdracht = (
            "Schrijf een korte felicitatie (1 tot 2 zinnen) voor een level 99.\n"
            f"Speler: {_wie(f.mention, f.rsn)}\nSkill: {metric_label(f.skill)}\n"
            f"Totaal aantal 99's van deze speler nu: {f.aantal_99s}"
        )
        return await self._genereer("schrijf_99", opdracht, 200) or fallback_99(f, sjabloon)

    async def schrijf_max(self, f: FeitenMax, sjabloon: str | None = None, ai: bool = True) -> str:
        if not ai:
            return fallback_max(f, sjabloon)
        opdracht = (
            "Schrijf een uitgebreidere, extra feestelijke felicitatie (3 tot 5 zinnen) omdat deze speler "
            "MAX is: alle 23 skills op 99.\n"
            f"Speler: {_wie(f.mention, f.rsn)}"
        )
        return await self._genereer("schrijf_max", opdracht, 400) or fallback_max(f, sjabloon)

    async def schrijf_stand(self, f: FeitenStand, ai: bool = True) -> str:
        if not ai:
            return fallback_stand(f)
        soort = "de definitieve uitslag" if f.eindstand else "een vlotte dagelijkse tussenstand-update"
        winnaars = ", ".join(w.rsn for w in f.stand.winnaars) or "geen"
        opdracht = (
            f"Schrijf {soort} (2 tot 4 zinnen) voor een clan-event. De ranglijst zelf staat al in een "
            "embed eronder, dus herhaal niet de hele lijst; noem hooguit de top 3.\n"
            f"Event: {f.type} — {f.titel}\nDoel: {metric_label(f.metric)} ({_eenheid(f.type)})\n"
            f"Tijd over: {'afgelopen' if f.eindstand else (f.tijd_over or 'onbekend')}\n"
            f"Winnaar(s)/koplopers: {winnaars}\nStand:\n{stand_tekst(f, top=5)}"
        )
        return await self._genereer("schrijf_stand", opdracht, 400) or fallback_stand(f)

    async def schrijf_aankondiging(self, f: FeitenAankondiging, ai: bool = True) -> str:
        if not ai:
            return fallback_aankondiging(f)
        eenheid = "de meeste kills" if f.type == "BOTW" else "de meeste XP"
        opdracht = (
            "Schrijf een enthousiaste aankondiging (2 tot 4 zinnen) voor een clan-event in #events. "
            "Start- en eindtijd staan al in de embed eronder, noem die niet. Roep op om mee te doen.\n"
            f"Event: {'Boss of the Week' if f.type == 'BOTW' else 'Skill of the Week'} — {f.titel}\n"
            f"Doel: {metric_label(f.metric)} (wie haalt {eenheid})"
        )
        if f.wens:
            opdracht += ("\nWens van de staff voor toon of inhoud (volg die, maar verzin geen feiten, "
                         f"prijzen of regels die hier niet staan): {f.wens[:300]}")
        return await self._genereer("schrijf_aankondiging", opdracht, 300) or fallback_aankondiging(f)
