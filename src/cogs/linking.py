"""Accountkoppeling: /koppel, /ontkoppel, /mijnrank en staff-commands voor leden."""

from __future__ import annotations

from datetime import datetime

import discord
from discord import app_commands
from discord.ext import commands

from src.bot.vvv_bot import VvvBot
from src.services import koppel_service
from src.services.event_engine import lokale_datum


class Koppelen(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot

    async def _vandaag(self):
        inst = await self.bot.instellingen()
        return lokale_datum(datetime.now().astimezone(), inst.timezone)

    @app_commands.command(name="koppel", description="Koppel je OSRS-naam (RSN) aan je Discord-account")
    @app_commands.describe(rsn="Je in-game naam, precies zoals in de clan")
    async def koppel(self, interaction: discord.Interaction, rsn: str) -> None:
        await interaction.response.defer(ephemeral=True)
        uitkomst = await koppel_service.koppel(self.bot.repo, str(interaction.user.id),
                                               interaction.user.display_name, rsn)
        await interaction.followup.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"🔗 {interaction.user.mention} koppelde RSN `{rsn}`.")

    @app_commands.command(name="ontkoppel", description="Haal de koppeling tussen je Discord en RSN weg")
    async def ontkoppel(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True)
        uitkomst = await koppel_service.ontkoppel(self.bot.repo, str(interaction.user.id))
        await interaction.followup.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"✂️ {interaction.user.mention} heeft zich ontkoppeld.")

    @app_commands.command(name="mijnrank", description="Zie je rank en wanneer de volgende komt")
    async def mijnrank(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True)
        uitkomst = await koppel_service.rank_overzicht(self.bot.repo, str(interaction.user.id),
                                                       await self._vandaag())
        await interaction.followup.send(uitkomst.boodschap, ephemeral=True)

    # ------------------------------------------------------------------ staff
    @app_commands.command(name="koppel_lid", description="(Staff) Koppel een Discord-lid aan een RSN")
    @app_commands.default_permissions(manage_guild=True)
    async def koppel_lid(self, interaction: discord.Interaction, lid: discord.Member, rsn: str) -> None:
        await interaction.response.defer(ephemeral=True)
        uitkomst = await koppel_service.koppel(self.bot.repo, str(lid.id), lid.display_name, rsn)
        await interaction.followup.send(uitkomst.boodschap.replace("Je bent", f"{lid.mention} is"),
                                        ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"🔗 {interaction.user.mention} koppelde {lid.mention} aan `{rsn}`.")

    @app_commands.command(name="zet_joindatum", description="(Staff) Pas de join-datum van een lid aan")
    @app_commands.describe(datum="Bijvoorbeeld 2024-11-16")
    @app_commands.default_permissions(manage_guild=True)
    async def zet_joindatum(self, interaction: discord.Interaction, rsn: str, datum: str) -> None:
        await interaction.response.defer(ephemeral=True)
        uitkomst = await koppel_service.zet_joindatum(self.bot.repo, rsn, datum)
        await interaction.followup.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"📅 {interaction.user.mention}: {uitkomst.boodschap}")

    @app_commands.command(name="zet_rank", description="(Staff) Zet handmatig de rank van een lid")
    @app_commands.describe(vastzetten="Ja = de bot past deze rank nooit meer automatisch aan")
    @app_commands.default_permissions(manage_guild=True)
    async def zet_rank(self, interaction: discord.Interaction, rsn: str, rank: str,
                       vastzetten: bool = False) -> None:
        await interaction.response.defer(ephemeral=True)
        uitkomst = await koppel_service.zet_rank(self.bot.repo, rsn, rank, vastzetten, str(interaction.user.id))
        await interaction.followup.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"🎖️ {interaction.user.mention}: {uitkomst.boodschap}")

    @zet_rank.autocomplete("rank")
    async def _rank_autocomplete(self, interaction: discord.Interaction, huidig: str):
        tiers = await self.bot.repo.rank_tiers()
        return [app_commands.Choice(name=t.name, value=t.name)
                for t in tiers if huidig.lower() in t.name.lower()][:25]


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Koppelen(bot))
