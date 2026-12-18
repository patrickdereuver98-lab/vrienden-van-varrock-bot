"""Houdt herhaalde staffmeldingen tegen, zodat een storing het logkanaal niet volspamt."""

from __future__ import annotations

import time
from collections.abc import Callable


class Demper:
    """Laat per sleutel hooguit één melding door binnen `interval` seconden."""

    def __init__(self, interval: float = 30 * 60, klok: Callable[[], float] = time.monotonic) -> None:
        self._interval = interval
        self._klok = klok
        self._laatst: dict[str, float] = {}

    def mag(self, sleutel: str) -> bool:
        nu = self._klok()
        vorige = self._laatst.get(sleutel)
        if vorige is not None and nu - vorige < self._interval:
            return False
        self._laatst[sleutel] = nu
        return True

    def reset(self, sleutel: str) -> None:
        """Na herstel: de volgende storing wordt weer meteen gemeld."""
        self._laatst.pop(sleutel, None)
