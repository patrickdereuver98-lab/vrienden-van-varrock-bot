"""Mag de bot deze rol vanzelf uitdelen? Eén controle voor de landing, het koppelen en ranks uit WOM."""

from __future__ import annotations

import discord

from src.bot.commando import staffdrempel
from src.services.instellingen import Instellingen
from src.services.landing import STAFFRECHTEN, RolInfo, rol_probleem


def rol_info(guild: discord.Guild, rol: discord.Role, inst: Instellingen) -> RolInfo:
    bingo = guild.get_role(inst.bingo_staff_vanaf_rol) if inst.bingo_staff_vanaf_rol else None
    drempels = [d for d in (staffdrempel(guild, inst), bingo) if d is not None and not d.is_default()]
    return RolInfo(rol.name, rol < guild.me.top_role,
                   [r for r in STAFFRECHTEN if getattr(rol.permissions, r)], rol.managed,
                   staff=rol.id == inst.staff_role_id or any(rol >= d for d in drempels))


def is_staffrol(guild: discord.Guild, rol: discord.Role, inst: Instellingen) -> bool:
    info = rol_info(guild, rol, inst)
    return info.staff or bool(info.rechten)


def uitdeelbare_rol(guild: discord.Guild, rol_id: int | None, wat: str,
                    inst: Instellingen) -> tuple[discord.Role | None, str | None]:
    """(rol, None) of (None, waarom niet)."""
    rol = guild.get_role(rol_id) if rol_id else None
    info = rol_info(guild, rol, inst) if rol is not None and not rol.is_default() else None
    fout = rol_probleem(info, wat)
    return (None if fout else rol), fout
