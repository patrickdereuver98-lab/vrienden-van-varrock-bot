"""Budget voor Gemini-aanroepen: hooguit zoveel per dag en per minuut, voor alle functies samen.

De gratis laag van de Gemini API heeft een vast aantal verzoeken per dag (RPD) en per minuut
(RPM) per project. Google zet de dagteller om middernacht Pacific-tijd terug; dit budget telt
daarom ook per Pacific-dag. Is het budget op, dan slaat de bot de AI over en gebruikt hij de
vaste tekst (of laat de staff een bingo-screenshot beoordelen).

Puur: geen netwerk of Discord. De tijd komt altijd van de aanroeper.
"""

from __future__ import annotations

from collections import deque
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

GOOGLE_TIJDZONE = ZoneInfo("America/Los_Angeles")
STANDAARD_PER_DAG = 18      # onder de 20 per dag van de gratis laag voor gemini-2.5-flash
STANDAARD_PER_MINUUT = 4    # onder de 5 per minuut van de gratis laag
MINUUT = timedelta(minutes=1)


def google_dag(nu: datetime) -> str:
    """De dag waarop Google het verzoek telt (YYYY-MM-DD, Pacific-tijd)."""
    return nu.astimezone(GOOGLE_TIJDZONE).date().isoformat()


class AiBudget:
    """Telt AI-aanroepen. `per_dag` of `per_minuut` op 0 betekent: geen grens."""

    def __init__(self, per_dag: int = STANDAARD_PER_DAG, per_minuut: int = STANDAARD_PER_MINUUT) -> None:
        self.per_dag = per_dag
        self.per_minuut = per_minuut
        self.dag: str | None = None
        self.aantal = 0
        self._recent: deque[datetime] = deque()
        self.gewijzigd = False  # True na een aanroep, tot de stand is opgeslagen

    def stel_in(self, per_dag: int, per_minuut: int) -> None:
        self.per_dag = max(0, per_dag)
        self.per_minuut = max(0, per_minuut)

    def _nieuwe_dag(self, nu: datetime) -> None:
        dag = google_dag(nu)
        if dag != self.dag:
            self.dag, self.aantal = dag, 0

    def _ruim_op(self, nu: datetime) -> None:
        while self._recent and nu - self._recent[0] >= MINUUT:
            self._recent.popleft()

    def dag_op(self, nu: datetime) -> bool:
        """Is het dagbudget op?"""
        self._nieuwe_dag(nu)
        return self.per_dag > 0 and self.aantal >= self.per_dag

    def wachttijd(self, nu: datetime) -> float:
        """Seconden tot er binnen de minuutgrens weer ruimte is (0 = nu al)."""
        self._ruim_op(nu)
        if self.per_minuut <= 0 or len(self._recent) < self.per_minuut:
            return 0.0
        return max(0.0, (self._recent[0] + MINUUT - nu).total_seconds())

    def neem(self, nu: datetime) -> bool:
        """Boek één aanroep als dat binnen beide grenzen past. False = niet aanroepen."""
        if self.dag_op(nu) or self.wachttijd(nu) > 0:
            return False
        self.aantal += 1
        self._recent.append(nu)
        self.gewijzigd = True
        return True

    def rest(self, nu: datetime) -> int | None:
        """Hoeveel aanroepen er vandaag nog over zijn (None = geen grens)."""
        self._nieuwe_dag(nu)
        return None if self.per_dag <= 0 else max(0, self.per_dag - self.aantal)

    # ------------------------------------------------------------------ opslaan en terugzetten
    def stand(self) -> dict[str, Any]:
        """Wat de bot in `bot_settings.ai_gebruik` bewaart (ook zichtbaar in het dashboard)."""
        return {"dag": self.dag, "aantal": self.aantal, "max": self.per_dag}

    def herstel(self, stand: Any, nu: datetime) -> None:
        """Zet de teller van vandaag terug na een herstart; een oude dag telt niet mee."""
        if not isinstance(stand, dict):
            return
        aantal = stand.get("aantal")
        if stand.get("dag") == google_dag(nu) and isinstance(aantal, int) and aantal > self.aantal:
            self.dag, self.aantal = stand["dag"], aantal
