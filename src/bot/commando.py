"""Hulpjes voor hybride commando's: elk commando werkt als slash-commando én met de prefix.

Eén functie per commando, dus geen dubbele code. Verschillen tussen beide vormen:
- `ephemeral=True` (alleen jij ziet het) werkt alleen bij slash; met de prefix is het antwoord zichtbaar.

Twee soorten rechten:
- `@staff`: wie staff is volgens de instelling "staff vanaf rol" (dashboard > Instellingen > Algemeen,
  standaard Captain en hoger). Dezelfde regel als bij drop-events. Deze commando's zijn zichtbaar in het
  slash-menu (Discord kan niet op een eigen rol filteren); de bot weigert ze voor iedereen die geen staff is.
- `@beheer`: alleen voor wie de server mag beheren (bot-instellingen en testmodus). Verborgen voor de rest.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, TypeVar

import discord
from discord import app_commands
from discord.ext import commands

from src.services.instellingen import Instellingen

T = TypeVar("T", bound=Callable)

# Markering op de callback, zodat /help weet welk deel van de lijst iemand mag zien.
RECHTEN_ATTR = "__vvv_rechten__"


def staffdrempel(guild: discord.Guild, inst: Instellingen) -> discord.Role | None:
    """De laagste rol die als staff telt: de keuze uit het dashboard, anders "Captain"."""
    drempel = guild.get_role(inst.event_staff_vanaf_rol) if inst.event_staff_vanaf_rol else None
    return drempel or discord.utils.find(lambda r: r.name.strip().lower() == "captain", guild.roles)


def is_staff(lid: discord.Member, inst: Instellingen) -> bool:
    """Staff = de gekozen rol (dashboard) of hoger, standaard "Captain" en hoger.

    Wie de server of berichten mag beheren, telt altijd mee."""
    rechten = lid.guild_permissions
    if rechten.manage_guild or rechten.manage_messages:
        return True
    if inst.staff_role_id and any(r.id == inst.staff_role_id for r in lid.roles):
        return True
    drempel = staffdrempel(lid.guild, inst)
    if drempel is None or drempel.is_default():
        return False  # @everyone als drempel zou iedereen staff maken
    # Rollen van bots en Server Booster tellen niet mee, ook als ze hoger staan dan de drempel.
    return any(not r.managed and not r.is_default() and r.position >= drempel.position for r in lid.roles)


async def is_staff_lid(bot: Any, gebruiker: discord.abc.User | None) -> bool:
    """Zelfde controle voor een knop of menu: buiten de server (DM) is niemand staff."""
    if not isinstance(gebruiker, discord.Member):
        return False
    return is_staff(gebruiker, await bot.instellingen())


async def _staff_check(ctx: commands.Context) -> bool:
    return await is_staff_lid(ctx.bot, ctx.author)


async def _beheer_check(ctx: commands.Context) -> bool:
    return isinstance(ctx.author, discord.Member) and ctx.author.guild_permissions.manage_guild


def staff(func: T) -> T:
    """Alleen voor staff (rol uit het dashboard). Zet deze onder @commands.hybrid_command."""
    setattr(func, RECHTEN_ATTR, "staff")
    return commands.check(_staff_check)(func)


def beheer(func: T) -> T:
    """Alleen voor wie de server mag beheren. Zet deze onder @commands.hybrid_command."""
    setattr(func, RECHTEN_ATTR, "beheer")
    func = app_commands.default_permissions(manage_guild=True)(func)
    return commands.check(_beheer_check)(func)


def rechten_van(command: commands.Command) -> str | None:
    """'staff', 'beheer' of None (iedereen)."""
    return getattr(command.callback, RECHTEN_ATTR, None)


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
