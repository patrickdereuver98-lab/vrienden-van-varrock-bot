"""Hulpjes voor hybride commando's: elk commando werkt als slash-commando én met de prefix.

Eén functie per commando, dus geen dubbele code. Verschillen tussen beide vormen:
- `ephemeral=True` (alleen jij ziet het) werkt alleen bij slash; met de prefix is het antwoord zichtbaar.
- Staff-commando's krijgen twee sloten: `default_permissions` verbergt ze in het slash-menu
  voor leden, `has_guild_permissions` weigert ze ook echt (ook bij prefix-gebruik).
"""

from __future__ import annotations

from collections.abc import Callable
from typing import TypeVar

from discord import app_commands
from discord.ext import commands

T = TypeVar("T", bound=Callable)


def staff(func: T) -> T:
    """Alleen voor mensen met 'Server beheren'. Zet deze onder @commands.hybrid_command."""
    func = app_commands.default_permissions(manage_guild=True)(func)
    return commands.has_guild_permissions(manage_guild=True)(func)


def keuze_waarde(invoer: str | None, keuzes: list[app_commands.Choice[str]]) -> str | None:
    """Zet prefix-invoer om naar de waarde van een keuze (op waarde of op naam, hoofdletterongevoelig).
    Slash-commando's leveren al de waarde aan; die komt hier ongewijzigd door."""
    if invoer is None:
        return None
    schoon = invoer.strip().lower()
    for k in keuzes:
        if schoon in (k.value.lower(), k.name.lower()):
            return k.value
    return None
