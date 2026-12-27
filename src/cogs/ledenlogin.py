"""Toegangslijst voor de ledenomgeving van vriendenvv.nl.

De bot ziet rollen veranderen en houdt `leden_toegang` bij; het dashboard laat alleen wie daarin staat
binnen. Loopt de lijst niet meer bij (bot plat, geen verbinding), dan veroudert `leden_toegang_stand`
en weigert het dashboard iedereen. Er gaat niets naar Discord.
"""

from __future__ import annotations

import asyncio
import logging

import discord
from discord.ext import commands, tasks

from src.bot.vvv_bot import VvvBot
from src.services.leden_toegang import ServerLid, mag_naar_binnen, toegestane_rollen

log = logging.getLogger(__name__)

RONDE_MINUTEN = 5  # het dashboard weigert na 15 minuten zonder nieuwe stand


def _server_lid(lid: discord.Member) -> ServerLid:
    return ServerLid(str(lid.id), frozenset(r.id for r in lid.roles), lid.bot, lid.pending)


class Ledenlogin(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self._slot = asyncio.Lock()
        self._verbonden = True  # de ronde wacht zelf tot de bot klaar is
        self.ronde.start()

    def cog_unload(self) -> None:
        self.ronde.cancel()

    # Zonder verbinding is het ledenoverzicht oud: dan de stand niet verversen.
    @commands.Cog.listener()
    async def on_disconnect(self) -> None:
        self._verbonden = False

    @commands.Cog.listener()
    async def on_ready(self) -> None:
        self._verbonden = True

    @commands.Cog.listener()
    async def on_resumed(self) -> None:
        self._verbonden = True

    def _guild(self) -> discord.Guild | None:
        """Altijd de server uit de omgeving (de clanserver), niet de keuze in het dashboard."""
        gid = self.bot.config.discord_guild_id
        return self.bot.get_guild(gid) if gid else None

    async def _regels(self) -> tuple[frozenset[int], set[str]]:
        inst = await self.bot.repo.instellingen()
        rollen = toegestane_rollen(await self.bot.repo.rank_tiers(), inst.rol_vrienden, inst.rol_akkoord)
        return rollen, await self.bot.repo.vertrokken_discord_ids()

    async def werk_bij(self) -> bool:
        """De hele lijst gelijktrekken met de server. False = overgeslagen."""
        guild = self._guild()
        if guild is None or guild.unavailable or not self._verbonden:
            log.warning("Ledentoegang overgeslagen: clanserver niet bereikbaar (controleer DISCORD_GUILD_ID)")
            return False
        async with self._slot:
            rollen, vertrokken = await self._regels()
            # Vers bij Discord ophalen: na een serverstoring kan de cache oude rollen houden. Mislukt
            # dit, dan gaat de fout omhoog en veroudert de stand.
            leden = [lid async for lid in guild.fetch_members(limit=None)]
            mag = {str(lid.id) for lid in leden if mag_naar_binnen(_server_lid(lid), rollen, vertrokken)}
            await self.bot.repo.zet_leden_toegang(str(guild.id), mag)
        return True

    async def _werk_lid_bij(self, lid: discord.Member) -> None:
        async with self._slot:
            rollen, vertrokken = await self._regels()
            await self.bot.repo.zet_lid_toegang(str(lid.id), mag_naar_binnen(_server_lid(lid), rollen, vertrokken))

    @commands.Cog.listener()
    async def on_member_update(self, oud: discord.Member, nieuw: discord.Member) -> None:
        guild = self._guild()
        if guild is None or nieuw.guild.id != guild.id:
            return
        if {r.id for r in oud.roles} == {r.id for r in nieuw.roles} and oud.pending == nieuw.pending:
            return
        try:
            await self._werk_lid_bij(nieuw)
        except Exception as fout:  # de volgende ronde zet het recht
            log.warning("Ledentoegang niet bijgewerkt: %s", type(fout).__name__)

    @commands.Cog.listener()
    async def on_raw_member_remove(self, payload: discord.RawMemberRemoveEvent) -> None:
        guild = self._guild()
        if guild is None or payload.guild_id != guild.id:
            return
        try:
            async with self._slot:
                await self.bot.repo.zet_lid_toegang(str(payload.user.id), False)
        except Exception as fout:
            log.warning("Ledentoegang niet ingetrokken: %s", type(fout).__name__)

    @tasks.loop(minutes=RONDE_MINUTEN)
    async def ronde(self) -> None:
        try:
            await self.werk_bij()
            await self.bot.repo.ruim_leden_sessies_op()
        except Exception as fout:  # tabel nog niet gemigreerd of storing: de stand veroudert vanzelf
            log.warning("Ledentoegang niet bijgewerkt: %s", type(fout).__name__)

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Ledenlogin(bot))
