"""Landingsbericht voor nieuwe leden: welke rollen iemand krijgt en wat er nog niet goed staat. Puur."""

from __future__ import annotations

from collections.abc import Collection
from dataclasses import dataclass

# Een rol met een van deze rechten deelt de bot nooit uit via een knop die iedereen kan indrukken.
STAFFRECHTEN = ("administrator", "manage_guild", "manage_roles", "manage_channels", "manage_messages",
                "manage_webhooks", "kick_members", "ban_members", "moderate_members", "mention_everyone")


@dataclass(frozen=True)
class RolInfo:
    naam: str
    onder_bot: bool  # Discord laat de bot alleen lagere rollen uitdelen
    rechten: Collection[str]
    van_bot: bool = False
    staff: bool = False  # telt door zijn plek in de lijst als staff (dashboard > "Staff vanaf rol")


def rol_probleem(rol: RolInfo | None, wat: str) -> str | None:
    """Waarom de bot deze rol niet kan of mag uitdelen, of None."""
    if rol is None:
        return f"De rol voor {wat} is niet gekozen of bestaat niet meer (dashboard > Instellingen > Leden)."
    if rol.van_bot:
        return f"De rol {rol.naam} hoort bij een bot of integratie en kan ik niet uitdelen."
    if rol.staff or any(r in STAFFRECHTEN for r in rol.rechten):
        return f"De rol {rol.naam} heeft staffrechten. Die deel ik niet uit via een knop."
    if not rol.onder_bot:
        return f"De rol {rol.naam} staat boven mijn eigen rol. Sleep mijn rol in Discord hoger."
    return None


def controle_tekst(problemen: list[str], open_kanalen: list[str], verborgen: int, zonder_akkoord: int) -> str:
    """Wat staff na het plaatsen ziet: wat nog misgaat en wat een nieuw lid nu al kan zien."""
    regels = [f"⚠️ {p}" for p in problemen]
    if open_kanalen:
        namen = ", ".join(f"#{k}" for k in open_kanalen[:15])
        meer = f" en nog {len(open_kanalen) - 15}" if len(open_kanalen) > 15 else ""
        regels.append(f"👀 Zonder regels te accepteren ziet iemand nu ook: {namen}{meer}.")
    else:
        regels.append("✅ Zonder regels te accepteren ziet iemand verder geen kanalen.")
    if verborgen:
        regels.append(f"{verborgen} kanalen kan ik niet zien en dus niet controleren.")
    if zonder_akkoord:
        wie = "1 persoon heeft" if zonder_akkoord == 1 else f"{zonder_akkoord} mensen hebben"
        regels.append(f"👥 {wie} de akkoord-rol nog niet. "
                      "Die verliezen toegang als je kanalen achter die rol zet.")
    return "\n".join(regels)
