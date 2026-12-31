"""Detectie van nieuwe 99's en Max. Puur en deterministisch."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

from src.services.osrs import MAX_LEVEL, SKILLS


@dataclass(frozen=True)
class Mijlpaal:
    account_id: str
    soort: str          # 'level_99' of 'max'
    skill: str | None   # None bij max
    aantal_99s: int

    @property
    def dedupe_sleutel(self) -> str:
        if self.soort == "max":
            return f"max:{self.account_id}"
        return f"99:{self.account_id}:{self.skill}"


@dataclass
class ProgressieResultaat:
    nieuwe_mijlpalen: list[Mijlpaal] = field(default_factory=list)
    baseline_mijlpalen: list[Mijlpaal] = field(default_factory=list)  # vastleggen, niet posten


def skills_op_99(levels: dict[str, int]) -> set[str]:
    return {s for s in SKILLS if levels.get(s, 0) >= MAX_LEVEL}


XP_99 = 13_034_431
BIJNA_99_MARGE = 500_000


def is_max(levels: dict[str, int]) -> bool:
    return all(levels.get(s, 0) >= MAX_LEVEL for s in SKILLS)


# Liep het WOM-profiel vóór de update met de 99 langer achter dan dit, dan is de 99 oud nieuws.
MAX_ACHTERSTAND = timedelta(days=7)


def liep_achter(snapshots: list[tuple[datetime, dict[str, int]]], skill: str | None) -> bool:
    """Zat er meer dan `MAX_ACHTERSTAND` tussen de eerste snapshot met deze 99 (of max, bij `skill`
    None) en de snapshot ervoor? Geen eerdere snapshot in de reeks telt ook als achterlopen.
    Staat de 99 nergens in de reeks, dan weten we het niet en is het antwoord nee."""
    vorige: datetime | None = None
    for moment, levels in sorted(snapshots, key=lambda s: s[0]):
        if is_max(levels) if skill is None else levels.get(skill, 0) >= MAX_LEVEL:
            return vorige is None or moment - vorige > MAX_ACHTERSTAND
        vorige = moment
    return False


def detecteer_mijlpalen(
    account_id: str,
    vorige_levels: dict[str, int],
    nieuwe_levels: dict[str, int],
    baseline_klaar: bool,
    al_gelogd: set[str] | None = None,
) -> ProgressieResultaat:
    """Vergelijk oude en nieuwe levels van één account.

    - Is de baseline nog niet gedaan, dan worden alle huidige 99's/Max alleen
      vastgelegd (baseline_mijlpalen) zodat er geen spamgolf ontstaat.
    - Anders is elke skill die van <99 (of onbekend-maar-eerder-gezien) naar 99
      gaat een nieuwe mijlpaal. Skills zonder vorige waarde tellen alleen als
      ze in de vorige snapshot ontbraken terwijl er wel een snapshot was.
    - `al_gelogd` (dedupe-sleutels) voorkomt dubbele meldingen.
    """
    al_gelogd = al_gelogd or set()
    resultaat = ProgressieResultaat()
    nu_99 = skills_op_99(nieuwe_levels)
    aantal = len(nu_99)

    kandidaten: list[Mijlpaal] = [
        Mijlpaal(account_id, "level_99", skill, aantal) for skill in sorted(nu_99)
    ]
    if is_max(nieuwe_levels):
        kandidaten.append(Mijlpaal(account_id, "max", None, aantal))

    if not baseline_klaar:
        resultaat.baseline_mijlpalen = [m for m in kandidaten if m.dedupe_sleutel not in al_gelogd]
        return resultaat

    had_snapshot = bool(vorige_levels)
    vorige_99 = skills_op_99(vorige_levels)
    was_max = is_max(vorige_levels) if had_snapshot else False

    for m in kandidaten:
        if m.dedupe_sleutel in al_gelogd:
            continue
        if m.soort == "max":
            if was_max:
                continue
        else:
            if m.skill in vorige_99:
                continue
            if m.skill not in vorige_levels and not had_snapshot:
                # Geen enkele eerdere data: behandel als baseline, niet als nieuw.
                resultaat.baseline_mijlpalen.append(m)
                continue
        resultaat.nieuwe_mijlpalen.append(m)

    return resultaat
