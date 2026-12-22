"""Bot-instellingen uit `bot_settings`, getypeerd en met veilige standaardwaarden."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import time
from typing import Any

from src.gedeeld import laad
from src.services.ai_budget import STANDAARD_PER_DAG, STANDAARD_PER_MINUUT
from src.services.event_concepten import ConceptRegels
from src.services.event_engine import EventFout, parse_uur_minuut, schone_prijzen

_GEDEELD = laad("instellingen")
KANAAL_SOORTEN: tuple[str, ...] = tuple(_GEDEELD["kanalen"])

# Functies die via het dashboard aan/uit kunnen. Standaard staat alles aan.
FEATURES: dict[str, str] = dict(_GEDEELD["features"])

PREFIX_STANDAARD: str = _GEDEELD["bot"]["prefix_standaard"]
PREFIX_MAX: int = _GEDEELD["bot"]["prefix_max"]
BIJNAAM_MAX: int = _GEDEELD["bot"]["bijnaam_max"]


def controleer_prefix(prefix: str) -> str | None:
    """Foutmelding, of None als de prefix bruikbaar is (1-5 tekens, geen spaties, geen /)."""
    if not prefix or len(prefix) > PREFIX_MAX:
        return f"De prefix moet 1 tot {PREFIX_MAX} tekens zijn."
    if any(t.isspace() for t in prefix) or prefix.startswith("/"):
        return "De prefix mag geen spaties bevatten en niet met / beginnen (dat is voor slash-commando's)."
    return None


def controleer_bijnaam(bijnaam: str) -> str | None:
    """Foutmelding, of None. Leeg betekent: geen bijnaam (de gewone botnaam)."""
    if len(bijnaam) > BIJNAAM_MAX:
        return f"De bijnaam mag maximaal {BIJNAAM_MAX} tekens zijn (grens van Discord)."
    return None


@dataclass
class Instellingen:
    test_mode: bool = True
    wom_group_id: int = 24359
    timezone: str = "Europe/Amsterdam"
    reminder_minutes: int = 60
    sync_interval_minutes: int = 1440  # één volledige WOM-sync per dag
    rank_check_interval_minutes: int = 360
    kanalen: dict[str, int | None] = field(default_factory=lambda: {k: None for k in KANAAL_SOORTEN})
    staff_role_id: int | None = None
    # Gekozen in het dashboard; leeg = DISCORD_GUILD_ID uit de omgeving (zie VvvBot.guild_id).
    actieve_server: int | None = None
    event_staff_vanaf_rol: int | None = None  # drop-events: deze rol en hoger = staff (leeg = rol "Captain")
    bingo_staff_vanaf_rol: int | None = None  # teamkanalen: deze rol en hoger kijkt mee (leeg = rol "General")
    last_wom_sync: str | None = None
    features: dict[str, bool] = field(default_factory=lambda: {k: True for k in FEATURES})
    prefix: str = PREFIX_STANDAARD
    bijnaam: str | None = None
    # Grenzen voor Gemini (0 = geen grens). Zie services/ai_budget.py.
    ai_max_per_dag: int = STANDAARD_PER_DAG
    ai_max_per_minuut: int = STANDAARD_PER_MINUUT
    bingo_max_per_dag: int = 30           # screenshots per lid per (Nederlandse) dag
    ai_gebruik: dict[str, Any] | None = None  # teller van vandaag, door de bot bijgehouden
    # Events: live top 10 en automatische voorstellen.
    stand_interval_minuten: int = 60      # zo vaak haalt de bot per lopend event de stand op
    event_prijzen: list[str] = field(default_factory=lambda: ["10M gp", "5M gp", "2M gp"])
    concept_startdag: int = 6             # 0 = maandag ... 6 = zondag
    concept_starttijd: str = "20:00"
    concept_duur_dagen: int = 7

    def aan(self, feature: str) -> bool:
        return self.features.get(feature, True)

    @property
    def concept_regels(self) -> ConceptRegels:
        try:
            tijd = parse_uur_minuut(self.concept_starttijd)
        except EventFout:
            tijd = time(20, 0)
        return ConceptRegels(self.concept_startdag, tijd, self.concept_duur_dagen, self.timezone)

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
    i.reminder_minutes = _int_of_none(rijen.get("reminder_minutes")) or i.reminder_minutes
    i.sync_interval_minutes = _int_of_none(rijen.get("sync_interval_minutes")) or i.sync_interval_minutes
    i.rank_check_interval_minutes = (
        _int_of_none(rijen.get("rank_check_interval_minutes")) or i.rank_check_interval_minutes
    )
    for soort in KANAAL_SOORTEN:
        i.kanalen[soort] = _int_of_none(rijen.get(f"channel_{soort}"))
    i.staff_role_id = _int_of_none(rijen.get("staff_role_id"))
    i.actieve_server = _int_of_none(rijen.get("actieve_server"))
    i.event_staff_vanaf_rol = _int_of_none(rijen.get("event_staff_vanaf_rol"))
    i.bingo_staff_vanaf_rol = _int_of_none(rijen.get("bingo_staff_vanaf_rol"))
    for feature in FEATURES:
        waarde = rijen.get(f"feature_{feature}")
        if isinstance(waarde, bool):
            i.features[feature] = waarde
    prefix = rijen.get("bot_prefix")
    if isinstance(prefix, str) and controleer_prefix(prefix) is None:
        i.prefix = prefix
    bijnaam = rijen.get("bot_bijnaam")
    if isinstance(bijnaam, str) and bijnaam.strip() and controleer_bijnaam(bijnaam.strip()) is None:
        i.bijnaam = bijnaam.strip()
    for veld in ("ai_max_per_dag", "ai_max_per_minuut", "bingo_max_per_dag"):
        waarde = _int_of_none(rijen.get(veld))
        if waarde is not None and waarde >= 0:
            setattr(i, veld, waarde)
    interval = _int_of_none(rijen.get("stand_interval_minuten"))
    if interval is not None:
        i.stand_interval_minuten = min(1440, max(15, interval))
    if isinstance(rijen.get("event_prijzen"), list):
        i.event_prijzen = schone_prijzen(rijen["event_prijzen"])
    dag = _int_of_none(rijen.get("concept_startdag"))
    if dag is not None and 0 <= dag <= 6:
        i.concept_startdag = dag
    if isinstance(rijen.get("concept_starttijd"), str):
        i.concept_starttijd = rijen["concept_starttijd"]
    duur = _int_of_none(rijen.get("concept_duur_dagen"))
    if duur is not None and 1 <= duur <= 31:
        i.concept_duur_dagen = duur
    if isinstance(rijen.get("ai_gebruik"), dict):
        i.ai_gebruik = rijen["ai_gebruik"]
    last = rijen.get("last_wom_sync")
    i.last_wom_sync = last if isinstance(last, str) else None
    return i


def parse_discord_id(tekst: str | None) -> str | None:
    """Valideer een kanaal- of rol-ID uit het dashboard. Leeg = None.

    Discord-ID's (snowflakes) zijn 17 tot 20 cijfers. Geeft de ID als tekst
    terug, zoals de bot hem in `bot_settings` verwacht.
    """
    schoon = (tekst or "").strip().lstrip("#<@&").rstrip(">")
    if not schoon:
        return None
    if not schoon.isdigit() or not 17 <= len(schoon) <= 20:
        raise ValueError(f"'{tekst}' is geen geldige Discord-ID (17 tot 20 cijfers).")
    return schoon
