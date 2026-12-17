"""Bot-instellingen uit `bot_settings`, getypeerd en met veilige standaardwaarden."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import time
from typing import Any

from src.services.event_engine import EventFout, parse_uur_minuut

KANAAL_SOORTEN = ("gz", "events", "ranks", "bot_logs", "test")


@dataclass
class Instellingen:
    test_mode: bool = True
    wom_group_id: int = 24359
    timezone: str = "Europe/Amsterdam"
    daily_update_time: str = "10:00"
    reminder_minutes: int = 60
    sync_interval_minutes: int = 60
    rank_check_interval_minutes: int = 360
    kanalen: dict[str, int | None] = field(default_factory=lambda: {k: None for k in KANAAL_SOORTEN})
    staff_role_id: int | None = None
    last_wom_sync: str | None = None

    @property
    def dagelijkse_tijd(self) -> time:
        try:
            return parse_uur_minuut(self.daily_update_time)
        except EventFout:
            return time(10, 0)

    def kanaal_voor(self, soort: str) -> int | None:
        """Kanaal waar een melding van `soort` heen moet. In testmodus gaat
        alles behalve bot-logs naar het testkanaal (als dat is ingesteld)."""
        if self.test_mode and soort != "bot_logs":
            return self.kanalen.get("test") or None
        return self.kanalen.get(soort)


def _int_of_none(waarde: Any) -> int | None:
    if waarde in (None, "", "null"):
        return None
    try:
        return int(waarde)
    except (TypeError, ValueError):
        return None


def uit_rijen(rijen: dict[str, Any]) -> Instellingen:
    """Bouw Instellingen uit een dict {key: value} (value is al JSON-gedecodeerd)."""
    i = Instellingen()
    if "test_mode" in rijen and rijen["test_mode"] is not None:
        i.test_mode = bool(rijen["test_mode"])
    i.wom_group_id = _int_of_none(rijen.get("wom_group_id")) or i.wom_group_id
    if isinstance(rijen.get("timezone"), str):
        i.timezone = rijen["timezone"]
    if isinstance(rijen.get("daily_update_time"), str):
        i.daily_update_time = rijen["daily_update_time"]
    i.reminder_minutes = _int_of_none(rijen.get("reminder_minutes")) or i.reminder_minutes
    i.sync_interval_minutes = _int_of_none(rijen.get("sync_interval_minutes")) or i.sync_interval_minutes
    i.rank_check_interval_minutes = (
        _int_of_none(rijen.get("rank_check_interval_minutes")) or i.rank_check_interval_minutes
    )
    for soort in KANAAL_SOORTEN:
        i.kanalen[soort] = _int_of_none(rijen.get(f"channel_{soort}"))
    i.staff_role_id = _int_of_none(rijen.get("staff_role_id"))
    last = rijen.get("last_wom_sync")
    i.last_wom_sync = last if isinstance(last, str) else None
    return i
