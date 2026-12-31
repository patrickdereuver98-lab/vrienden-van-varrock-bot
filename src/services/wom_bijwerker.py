"""Houdt de spelers van de clan op Wise Old Man actueel en ziet wie er nieuwe levels heeft.

WOM kent alleen nieuwe levels van spelers die zijn bijgewerkt. De bot werkt daarom zelf bij: wie
speelt of bijna 99 is elk uur, de rest elke zes uur. Wie door iemand anders is bijgewerkt (RuneLite-
plugin) ziet hij binnen vijf minuten in de ledenlijst.
"""

from __future__ import annotations

import logging
from collections import deque
from collections.abc import Awaitable, Callable, Iterable
from datetime import datetime, timedelta, timezone

from src.services.wom_client import WomClient, WomFout, WomLid, WomPauze, WomStand

log = logging.getLogger(__name__)

# WOM vraagt 1 tot 6 uur tussen twee keer bijwerken; korter kan een IP-blokkade geven.
SNEL = timedelta(hours=1)
RUSTIG = timedelta(hours=6)
ACTIEF_BINNEN = timedelta(hours=24)
OPNIEUW_NA_MISLUKKEN = timedelta(minutes=30)
MAX_SNELLE_POGINGEN = 3
LIJST_VERVERSEN_NA = timedelta(minutes=5)
# Verzoeken per minuut. Met sleutel mag 100 per minuut en 20.000 per dag, zonder 20 en 3000.
PER_RONDE_MET_SLEUTEL = 8
PER_RONDE = 2
NOOIT = datetime.min.replace(tzinfo=timezone.utc)


def te_updaten(leden: Iterable[WomLid], nu: datetime, geprobeerd: dict[int, datetime],
               bijna_99: set[int] = frozenset(), mislukt: dict[int, int] | None = None) -> list[WomLid]:
    """Wie aan de beurt is, het verst over tijd eerst.

    Wie de bot zelf kortgeleden al probeerde slaat hij over; na een mislukte poging probeert hij
    het een paar keer sneller opnieuw."""
    mislukt = mislukt or {}
    aan_de_beurt: list[tuple[float, WomLid]] = []
    for lid in leden:
        if not lid.username:
            continue
        actief = lid.gewijzigd_op is not None and nu - lid.gewijzigd_op <= ACTIEF_BINNEN
        om_de = SNEL if actief or lid.player_id in bijna_99 else RUSTIG
        oud = nu - (lid.bijgewerkt_op or NOOIT)
        if oud < om_de:
            continue
        if lid.player_id in geprobeerd:
            fouten = mislukt.get(lid.player_id, 0)
            wacht = OPNIEUW_NA_MISLUKKEN if 0 < fouten <= MAX_SNELLE_POGINGEN else om_de
            if nu - geprobeerd[lid.player_id] < wacht:
                continue
        aan_de_beurt.append((oud / om_de, lid))
    return [lid for _, lid in sorted(aan_de_beurt, key=lambda p: p[0], reverse=True)]


class WomBijwerker:
    def __init__(self) -> None:
        self._wachtrij: deque[WomLid] = deque()
        self._extern: dict[int, WomLid] = {}       # door iemand anders bijgewerkt, nog op te halen
        self._lijst_van: datetime | None = None
        self._geprobeerd: dict[int, datetime] = {}
        self._mislukt: dict[int, int] = {}
        self._gezien: dict[int, datetime] = {}     # laatste wijziging die we al kennen

    async def ronde(self, wom: WomClient, group_id: int, nu: datetime,
                    bijna_99: Callable[[], Awaitable[set[int]]] | None = None) -> dict[int, WomStand]:
        """Een paar verzoeken aan WOM. Geeft de spelers terug bij wie er iets veranderd is."""
        if self._lijst_van is None or nu - self._lijst_van >= LIJST_VERVERSEN_NA:
            await self._ververs(wom, group_id, nu, await bijna_99() if bijna_99 else set())
        veranderd: dict[int, WomStand] = {}
        ruimte = PER_RONDE_MET_SLEUTEL if wom.met_sleutel else PER_RONDE
        try:
            while ruimte and self._extern:
                lid = self._extern.pop(next(iter(self._extern)))
                ruimte -= 1
                try:
                    self._noteer(lid, await wom.speler_stand(lid.username), veranderd)
                except WomPauze:
                    raise
                except WomFout as fout:
                    log.info("WOM-stand van een speler ophalen mislukt: %s", fout)
            while ruimte and self._wachtrij:
                lid = self._wachtrij.popleft()
                ruimte -= 1
                self._geprobeerd[lid.player_id] = nu
                stand = await wom.werk_speler_bij(lid.username)
                if stand is None:
                    self._mislukt[lid.player_id] = self._mislukt.get(lid.player_id, 0) + 1
                else:
                    self._mislukt.pop(lid.player_id, None)
                    self._extern.pop(lid.player_id, None)
                    self._noteer(lid, stand, veranderd)
        except WomPauze as fout:
            log.warning("Spelers bijwerken op WOM onderbroken: %s", fout)
        return veranderd

    async def _ververs(self, wom: WomClient, group_id: int, nu: datetime, bijna_99: set[int]) -> None:
        leden = await wom.groepsleden(group_id)
        self._lijst_van = nu
        for lid in leden:
            if lid.player_id not in self._gezien:  # beginstand; de 99-check vangt wat hiervoor viel
                self._gezien[lid.player_id] = lid.gewijzigd_op or NOOIT
            elif lid.gewijzigd_op and lid.gewijzigd_op > self._gezien[lid.player_id]:
                self._extern[lid.player_id] = lid
        self._wachtrij = deque(te_updaten(leden, nu, self._geprobeerd, bijna_99, self._mislukt))

    def _noteer(self, lid: WomLid, stand: WomStand | None, veranderd: dict[int, WomStand]) -> None:
        if stand and stand.gewijzigd_op and stand.gewijzigd_op > self._gezien.get(lid.player_id, NOOIT):
            self._gezien[lid.player_id] = stand.gewijzigd_op
            veranderd[lid.player_id] = stand
