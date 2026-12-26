"""Houdt de spelers van de clan op Wise Old Man actueel.

WOM kent alleen nieuwe levels van spelers die zijn bijgewerkt. Wie de RuneLite-plugin niet gebruikt,
blijft anders dagen achterlopen. De bot werkt ze daarom zelf bij, een paar per minuut.
"""

from __future__ import annotations

import logging
from collections import deque
from collections.abc import Iterable
from datetime import datetime, timedelta

from src.services.wom_client import WomClient, WomLid

log = logging.getLogger(__name__)

VEROUDERD_NA = timedelta(hours=6)
LIJST_VERVERSEN_NA = timedelta(minutes=30)
# Ruim binnen de limiet zonder API-sleutel (20 per minuut, 3000 per dag).
PER_RONDE = 2


def te_updaten(leden: Iterable[WomLid], nu: datetime, geprobeerd: dict[int, datetime]) -> list[WomLid]:
    """Leden die langer dan `VEROUDERD_NA` niet zijn bijgewerkt, langst geleden eerst.

    Wie de bot zelf kortgeleden al probeerde (ook zonder succes) slaat hij over."""
    grens = nu - VEROUDERD_NA
    oud = [lid for lid in leden
           if lid.username
           and (lid.bijgewerkt_op is None or lid.bijgewerkt_op <= grens)
           and (lid.player_id not in geprobeerd or geprobeerd[lid.player_id] <= grens)]
    return sorted(oud, key=lambda lid: lid.bijgewerkt_op.timestamp() if lid.bijgewerkt_op else 0.0)


class WomBijwerker:
    def __init__(self) -> None:
        self._wachtrij: deque[WomLid] = deque()
        self._lijst_van: datetime | None = None
        self._geprobeerd: dict[int, datetime] = {}

    async def ronde(self, wom: WomClient, group_id: int, nu: datetime) -> int:
        """Werk maximaal `PER_RONDE` spelers bij; geeft terug hoeveel er lukten."""
        # Ook een niet-lege wachtrij verversen: wie intussen al is bijgewerkt, valt er dan uit.
        if self._lijst_van is None or nu - self._lijst_van >= LIJST_VERVERSEN_NA:
            leden = await wom.groepsleden(group_id)
            self._lijst_van = nu
            self._wachtrij.clear()
            self._wachtrij.extend(te_updaten(leden, nu, self._geprobeerd))
            if self._wachtrij:
                log.info("WOM: %d spelers om bij te werken", len(self._wachtrij))
        gelukt = 0
        for _ in range(min(PER_RONDE, len(self._wachtrij))):
            lid = self._wachtrij.popleft()
            self._geprobeerd[lid.player_id] = nu
            gelukt += await wom.werk_speler_bij(lid.username)
        return gelukt
