"""Teamkanalen van de PvM-bingo: namen, rechten en de tekst in het infokanaal. Puur, zonder Discord.

Per team maakt de bot (`src/bot/teamkanalen.py`) een categorie met vier kanalen: informatie, inleveren,
chat en een voicekanaal. Alleen de teamleden, staff vanaf een rol (standaard General) en de bot zien ze.
De ID's staan in `bingo_teams.kanalen`:
{"categorie", "info", "inleveren", "chat", "spraak", "info_bericht", "naam"}; `naam` is de teamnaam
waarmee de kanalen voor het laatst zijn benoemd.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from src.services.bingo_engine import Team, Vakje

SOORTEN = ("info", "inleveren", "chat", "spraak")
STAFF_ROL_STANDAARD = "general"

# Zonder deze rechten in de server kan de bot geen afgeschermde kanalen maken en beheren.
NODIG = {
    "manage_channels": "Kanalen beheren",
    "manage_roles": "Rollen beheren",
    "view_channel": "Kanalen bekijken",
    "connect": "Verbinden (voice)",
}

_LEZEN = {"view_channel": True, "read_message_history": True}
_SCHRIJVEN = {"send_messages": True, "attach_files": True, "embed_links": True, "add_reactions": True}
_PRATEN = {"connect": True, "speak": True}


def rechten(wie: str, soort: str) -> dict[str, bool]:
    """Rechten voor `wie` ("iedereen", "lid", "staff" of "bot") in een kanaal van `soort`."""
    if wie == "iedereen":
        return {"view_channel": False}
    if wie == "lid" and soort == "info":
        # Alleen lezen: hier staat de kaart die de bot bijwerkt.
        return {**_LEZEN, "send_messages": False, "create_public_threads": False, "create_private_threads": False}
    return {**_LEZEN, **_SCHRIJVEN, **_PRATEN}


def _slug(naam: str) -> str:
    schoon = unicodedata.normalize("NFKD", naam).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", schoon).strip("-")


def kanaalnamen(team: Team) -> dict[str, str]:
    """{"categorie": .., "info": .., ...} voor een team. 'Team Rood' en 'Rood' geven dezelfde namen."""
    kaal = re.sub(r"^team\s+", "", team.naam.strip(), flags=re.I) or team.naam.strip()
    slug = _slug(kaal) or f"team-{team.id[:4]}"
    return {"categorie": f"Bingo · Team {kaal}"[:100], "info": f"info-{slug}", "inleveren": f"inleveren-{slug}",
            "chat": f"chat-{slug}", "spraak": f"Team {kaal}"[:100]}


def wil_teamkanalen(bingo: Mapping[str, Any], teams: Sequence[Team]) -> bool:
    """Eigen kanalen hebben alleen zin met echte teams, niet als de hele clan samen één team is."""
    return bingo.get("team_kanalen") is not False and (len(teams) > 1 or any(t.leden or t.rol_id for t in teams))


def ontbrekende_rechten(heeft: Mapping[str, bool]) -> list[str]:
    return [naam for recht, naam in NODIG.items() if not heeft.get(recht)]


def staffrol_ids(rollen: Iterable[Mapping[str, Any]], gekozen: int | None) -> list[int]:
    """Rol-ID's vanaf de gekozen rol (zonder keuze: de rol "General") en hoger.

    `rollen`: {"id", "naam", "positie", "overslaan"}; `overslaan` = @everyone en rollen van bots.
    Leeg als de drempelrol niet bestaat: dan maakt de bot niets, in plaats van staff buiten te sluiten.
    """
    rollen = [r for r in rollen if not r.get("overslaan")]
    drempel = next((r for r in rollen if r["id"] == gekozen), None) if gekozen else next(
        (r for r in rollen if str(r["naam"]).strip().lower() == STAFF_ROL_STANDAARD), None)
    if drempel is None:
        return []
    return [r["id"] for r in rollen if r["positie"] >= drempel["positie"]]


def info_tekst(titel: str, team: Team, vakjes: Iterable[Vakje]) -> str:
    """Het vastgepinde bericht in het infokanaal: hoe het werkt en wat er op de kaart staat."""
    inleveren = f"<#{team.kanalen['inleveren']}>" if team.kanalen.get("inleveren") else "het inleverkanaal"
    kop = (f"🎯 **{titel}** · team {team.naam}\n"
           f"Drop van de kaart? Zet een screenshot in {inleveren}, dan vinkt de bot het vakje af. "
           "Deze kaart werkt zichzelf bij.\n\n**Op de kaart**")
    regels: list[str] = []
    ruimte = 1900 - len(kop)
    for v in sorted(vakjes, key=lambda v: v.positie):
        regel = f"{v.positie + 1}. {v.naam}"
        ruimte -= len(regel) + 1
        if ruimte < 0:
            regels.append("… de rest staat op het plaatje.")
            break
        regels.append(regel)
    return "\n".join([kop, *regels])
