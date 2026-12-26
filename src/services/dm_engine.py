"""Welke persoonlijke DM's moeten eruit? Puur en deterministisch, zonder Discord of netwerk.

Drie momenten:
- nieuwe rank: de bot gaf een rank-up (rank en Discord-rol) of staff zette de rank zelf hoger;
- event gewonnen: plek 1 of een prijs, zodra de uitslag in Discord staat;
- nieuwe rank na een eventwinst: staff geeft een recente winnaar een speciale rank.

Elke DM heeft een vaste sleutel, zodat dezelfde DM nooit twee keer gaat (les 2).
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta

from src.services.event_engine import eenheid as event_eenheid
from src.services.event_engine import formatteer_getal
from src.services.rank_engine import RankTier
from src.services.teksten import PER_KEY, kies_versie, tekst_of_standaard, vul_in

# Staff kan een verkeerde klik nog herstellen voordat de DM gaat.
BEDENKTIJD = timedelta(minutes=1)
# Zo lang na een eventwinst hoort een nieuwe speciale rank bij die winst.
WINST_TELT = timedelta(days=30)

_MET_SCORE = re.compile(r",?\s*met \{score\}")
_PLACEHOLDER = re.compile(r"\{(\w+)\}")


@dataclass(frozen=True)
class DmLid:
    member_id: str
    discord_id: str | None
    rsn: str
    rank: str | None
    status: str = "actief"

    @property
    def bereikbaar(self) -> bool:
        return bool(self.discord_id) and self.status != "verlaten"


@dataclass(frozen=True)
class RankWijziging:
    """Een doorgevoerde rank: een gemelde rank-up van de bot of een wijziging door staff."""
    id: int
    lid: DmLid
    van: str | None
    naar: str
    op: datetime
    door_staff: bool = False  # True = uit rank_history, False = rank-up van de bot
    dagen: int | None = None  # dagen in de clan op het moment van de nieuwe rank


@dataclass(frozen=True)
class Winst:
    event_id: str
    event_type: str  # BOTW / SOTW / LOS / DROP
    titel: str
    lid: DmLid
    rsn: str
    positie: int
    score: int
    prijs: str | None
    op: datetime
    metric: str = ""  # bepaalt bij een los event of de score kc of XP is

    @property
    def gewonnen(self) -> bool:
        return self.positie == 1 or bool(self.prijs)


@dataclass(frozen=True)
class Dm:
    sleutel: str
    lid: DmLid
    tekst_key: str
    waarden: dict[str, object]


def stil_sleutel(wijziging_id: int) -> str:
    """Staff koos in het dashboard 'geen DM' bij deze rankwijziging (zie werkLidBij)."""
    return f"dm:stil:{wijziging_id}"


def rank_dms(wijzigingen: Iterable[RankWijziging], winsten: Iterable[Winst], tiers: Iterable[RankTier],
             nu: datetime) -> list[Dm]:
    """DM's voor doorgevoerde ranks. Alleen omhoog, en alleen als het lid die rank nu nog heeft."""
    per_naam = {t.name: t for t in tiers}
    wijzigingen = list(wijzigingen)
    winsten = [w for w in winsten if w.gewonnen]
    uit: dict[str, Dm] = {}
    for w in wijzigingen:
        tier = per_naam.get(w.naar)
        if tier is None or not w.lid.bereikbaar or w.lid.rank != w.naar or nu - w.op < BEDENKTIJD:
            continue
        van = per_naam.get(w.van or "")
        if van is not None and van.sort_order >= tier.sort_order:
            continue
        if w.door_staff and any(x.door_staff and x.lid.member_id == w.lid.member_id and x.van == w.naar and x.op < w.op
                                for x in wijzigingen):
            continue  # staff herstelt een vergissing: deze rank had het lid al
        waarden: dict[str, object] = {"rsn": w.lid.rsn, "naar": w.naar,
                                      "dagen": "" if w.dagen is None else w.dagen}
        if tier.is_auto or not w.door_staff:
            # Zelfde sleutel voor een rank-up en handmatig zetten: samen één DM.
            dm = Dm(f"dm:rank:{w.lid.member_id}:{w.naar}", w.lid, "dm_rankup", waarden)
        else:
            winst = max((x for x in winsten if x.lid.member_id == w.lid.member_id
                         and timedelta(0) <= w.op - x.op <= WINST_TELT), key=lambda x: x.op, default=None)
            sleutel = f"dm:rank:{w.lid.member_id}:{w.naar}:{w.id}"
            dm = (Dm(sleutel, w.lid, "dm_winst_rank", waarden | {"event": winst.titel}) if winst
                  else Dm(sleutel, w.lid, "dm_rankup", waarden))
        uit.setdefault(dm.sleutel, dm)
    return list(uit.values())


def winst_dms(winsten: Iterable[Winst]) -> list[Dm]:
    """Eén DM per lid per event; met meerdere accounts telt de beste plek."""
    uit: dict[str, Dm] = {}
    for w in sorted(winsten, key=lambda w: w.positie):
        if not w.gewonnen or not w.lid.bereikbaar:
            continue
        eenheid = (("item" if w.score == 1 else "items") if w.event_type == "DROP"
                   else event_eenheid(w.event_type, w.metric))
        dm = Dm(f"dm:winst:{w.event_id}:{w.lid.member_id}", w.lid, "dm_winst", {
            "rsn": w.rsn, "event": w.titel, "plek": w.positie,
            # Winnaar door staff gekozen (eigen event zonder KC of XP): er is geen score.
            "score": "" if w.event_type == "LOS" and not w.metric else f"{formatteer_getal(w.score)} {eenheid}",
            "prijs": w.prijs or "",
        })
        uit.setdefault(dm.sleutel, dm)
    return list(uit.values())


def schrijf_dm(dm: Dm, teksten: Mapping[str, str]) -> str:
    """Vul de tekst in. Staan er meerdere versies in (gescheiden door een regel `---`), dan ligt per
    DM vast welke het wordt. Een regel met een lege waarde, zoals {prijs} zonder prijs, valt weg;
    blijft er niets over, dan gaat de standaardtekst."""
    return _vul(dm, tekst_of_standaard(dm.tekst_key, dict(teksten))) or _vul(dm, PER_KEY[dm.tekst_key].standaard)


def _vul(dm: Dm, sjabloon: str) -> str:
    if dm.waarden.get("score") == "":
        sjabloon = _MET_SCORE.sub("", sjabloon)  # anders valt de hele regel weg
    regels = [r for r in kies_versie(sjabloon, dm.sleutel).splitlines()
              if not any(dm.waarden.get(p) == "" for p in _PLACEHOLDER.findall(r))]
    return vul_in("\n".join(regels), dm.waarden).strip()
