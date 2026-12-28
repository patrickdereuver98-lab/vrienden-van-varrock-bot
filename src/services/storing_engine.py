"""Bewaking van de koppelingen: wanneer is iets een storing, en wanneer melden we het.

Puur en getest, zonder Discord of netwerk. De bot controleert elke ronde een koppeling
(gelukt / mislukt / geen gegevens) en `verwerk` zegt wat er met het Discord-bericht moet:

- Pas na `drempel` mislukte controles op rij is het een storing (geen melding bij één hapering).
- Per storing één bericht. Zolang hij loopt, komt er niets bij.
- Is het opgelost, dan wordt datzelfde bericht bewerkt (geen nieuw bericht).
- Gaat het binnen `NAZORG` na herstel opnieuw mis, dan wordt het oude bericht weer een
  storingsbericht in plaats van dat er een tweede bij komt.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from enum import Enum
from zoneinfo import ZoneInfo

AMSTERDAM = ZoneInfo("Europe/Amsterdam")
NAZORG = timedelta(minutes=30)
OFFLINE_DREMPEL = timedelta(minutes=10)

# Leesbare naam per koppeling (ook de volgorde in het dashboard).
NAMEN = {
    "wom": "Wise Old Man",
    "supabase": "Supabase (database)",
    "gemini": "Gemini (AI)",
    "dashboard": "Dashboard",
    "backup": "Back-up van de database",
}


class Actie(Enum):
    GEEN = "geen"
    MELD = "meld"            # nieuw storingsbericht plaatsen
    WEER_STORING = "weer"    # bestaand (net herstelde) bericht weer op storing zetten
    HERSTEL = "herstel"      # bestaand bericht bewerken naar opgelost


@dataclass(frozen=True)
class KoppelingStaat:
    koppeling: str
    staat: str = "onbekend"  # ok / storing / onbekend
    detail: str | None = None
    sinds: datetime | None = None
    fouten_op_rij: int = 0
    storing_sinds: datetime | None = None
    hersteld_op: datetime | None = None
    kanaal_id: str | None = None
    bericht_id: str | None = None


def verwerk(oud: KoppelingStaat, gelukt: bool | None, detail: str | None, nu: datetime,
            drempel: int = 2, reset_bij_geen: bool = False) -> tuple[KoppelingStaat, Actie]:
    """Nieuwe staat na één controle. `gelukt=None` = geen gegevens (bv. Gemini zonder aanroepen).

    `reset_bij_geen`: een ronde zonder gegevens breekt de reeks mislukte controles (voor Gemini,
    zodat twee losse fouten uren uit elkaar geen storing worden).
    """
    if gelukt is None:
        if oud.staat == "storing":
            return oud, Actie.GEEN  # geen nieuws: storing blijft staan tot een controle slaagt
        return replace(oud, detail=detail if detail is not None else oud.detail, sinds=oud.sinds or nu,
                       fouten_op_rij=0 if reset_bij_geen else oud.fouten_op_rij), Actie.GEEN

    if gelukt:
        if oud.staat == "storing":
            nieuw = replace(oud, staat="ok", detail=detail, sinds=nu, fouten_op_rij=0, hersteld_op=nu)
            return nieuw, (Actie.HERSTEL if oud.bericht_id else Actie.GEEN)
        sinds = oud.sinds if oud.staat == "ok" and oud.sinds else nu
        return replace(oud, staat="ok", detail=detail, sinds=sinds, fouten_op_rij=0), Actie.GEEN

    fouten = oud.fouten_op_rij + 1
    if oud.staat == "storing":
        nieuw = replace(oud, detail=detail or oud.detail, fouten_op_rij=fouten)
        # Het storingsbericht is (nog) niet geplaatst, bv. kanaal onbekend: opnieuw proberen.
        return nieuw, (Actie.GEEN if oud.bericht_id else Actie.MELD)
    if fouten < drempel:
        return replace(oud, detail=detail or oud.detail, fouten_op_rij=fouten), Actie.GEEN

    nieuw = replace(oud, staat="storing", detail=detail, sinds=nu, fouten_op_rij=fouten, storing_sinds=nu)
    if oud.bericht_id and oud.hersteld_op and nu - oud.hersteld_op < NAZORG:
        return nieuw, Actie.WEER_STORING
    return replace(nieuw, kanaal_id=None, bericht_id=None, hersteld_op=None), Actie.MELD


def _klok(t: datetime) -> str:
    return t.astimezone(AMSTERDAM).strftime("%H:%M")


def duur_tekst(van: datetime, tot: datetime) -> str:
    minuten = max(1, round((tot - van).total_seconds() / 60))
    if minuten < 60:
        return f"{minuten} min"
    uren, rest = divmod(minuten, 60)
    if uren >= 24:
        dagen, uren = divmod(uren, 24)
        return f"{dagen} d {uren} u"
    return f"{uren} u {rest} min" if rest else f"{uren} u"


def storing_tekst(s: KoppelingStaat) -> str:
    naam = NAMEN.get(s.koppeling, s.koppeling)
    sinds = f" sinds {_klok(s.storing_sinds)}" if s.storing_sinds else ""
    detail = f"\n{s.detail}" if s.detail else ""
    return (f"🔴 **Storing: {naam}**{sinds}.{detail}\n"
            "De bot blijft het proberen en past dit bericht aan zodra het weer werkt.")[:1900]


def hersteld_tekst(s: KoppelingStaat) -> str:
    naam = NAMEN.get(s.koppeling, s.koppeling)
    if s.storing_sinds and s.hersteld_op:
        periode = (f" Storing van {_klok(s.storing_sinds)} tot {_klok(s.hersteld_op)} "
                   f"({duur_tekst(s.storing_sinds, s.hersteld_op)}).")
    else:
        periode = ""
    return f"✅ **Opgelost: {naam}**.{periode} Alles werkt weer."


def offline_tekst(laatst_gezien: datetime, nu: datetime) -> str | None:
    """Melding na een herstart als de bot langer dan `OFFLINE_DREMPEL` weg was, anders None."""
    if nu - laatst_gezien < OFFLINE_DREMPEL:
        return None
    return (f"🟡 De bot was offline van {_klok(laatst_gezien)} tot {_klok(nu)} "
            f"({duur_tekst(laatst_gezien, nu)}). Hij draait weer.")


def dashboard_gelukt(fouten_recent: int, grens: int = 3) -> bool:
    """Het dashboard is in storing als er in het venster `grens` of meer onverwachte fouten waren.

    Eén losse fout staat alleen in het logboek; pas bij herhaling is het een storing.
    """
    return fouten_recent < grens
