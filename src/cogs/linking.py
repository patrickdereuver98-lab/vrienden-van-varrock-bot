"""Accountkoppeling: koppel, ontkoppel, mijnrank en staff-commando's voor leden (slash en prefix)."""

from __future__ import annotations

from datetime import datetime

import discord
from discord import app_commands
from discord.ext import commands

from src.bot.commando import staff
from src.bot.vvv_bot import VvvBot
from src.services import koppel_service
from src.services.event_engine import lokale_datum


class Koppelen(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot

    async def _vandaag(self):
        inst = await self.bot.instellingen()
        return lokale_datum(datetime.now().astimezone(), inst.timezone)

    @commands.hybrid_command(name="koppel", description="Koppel je OSRS-naam (RSN) aan je Discord-account")
    @app_commands.describe(rsn="Je in-game naam, precies zoals in de clan")
    async def koppel(self, ctx: commands.Context, *, rsn: str) -> None:
        await ctx.defer(ephemeral=True)
        uitkomst = await koppel_service.koppel(self.bot.repo, str(ctx.author.id),
                                               ctx.author.display_name, rsn)
        await ctx.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"🔗 {ctx.author.mention} koppelde RSN `{rsn}`.")

    @commands.hybrid_command(name="ontkoppel", description="Haal de koppeling tussen je Discord en RSN weg")
    async def ontkoppel(self, ctx: commands.Context) -> None:
        await ctx.defer(ephemeral=True)
        uitkomst = await koppel_service.ontkoppel(self.bot.repo, str(ctx.author.id))
        await ctx.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"✂️ {ctx.author.mention} heeft zich ontkoppeld.")

    @commands.hybrid_command(name="mijnrank", description="Zie je rank en wanneer de volgende komt")
    async def mijnrank(self, ctx: commands.Context) -> None:
        await ctx.defer(ephemeral=True)
        uitkomst = await koppel_service.rank_overzicht(self.bot.repo, str(ctx.author.id),
                                                       await self._vandaag())
        await ctx.send(uitkomst.boodschap, ephemeral=True)

    # ------------------------------------------------------------------ staff
    @commands.hybrid_command(name="koppel_lid", description="(Staff) Koppel een Discord-lid aan een RSN")
    @staff
    async def koppel_lid(self, ctx: commands.Context, lid: discord.Member, rsn: str) -> None:
        await ctx.defer(ephemeral=True)
        uitkomst = await koppel_service.koppel(self.bot.repo, str(lid.id), lid.display_name, rsn)
        await ctx.send(uitkomst.boodschap.replace("Je bent", f"{lid.mention} is"),
                                        ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"🔗 {ctx.author.mention} koppelde {lid.mention} aan `{rsn}`.")

    @commands.hybrid_command(name="zet_joindatum", description="(Staff) Pas de join-datum van een lid aan")
    @app_commands.describe(datum="Bijvoorbeeld 2024-11-16")
    @staff
    async def zet_joindatum(self, ctx: commands.Context, rsn: str, datum: str) -> None:
        await ctx.defer(ephemeral=True)
        uitkomst = await koppel_service.zet_joindatum(self.bot.repo, rsn, datum)
        await ctx.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"📅 {ctx.author.mention}: {uitkomst.boodschap}")

    @commands.hybrid_command(name="zet_rank", description="(Staff) Zet handmatig de rank van een lid")
    @app_commands.describe(vastzetten="Ja = de bot past deze rank nooit meer automatisch aan")
    @staff
    async def zet_rank(self, ctx: commands.Context, rsn: str, rank: str,
                       vastzetten: bool = False) -> None:
        await ctx.defer(ephemeral=True)
        uitkomst = await koppel_service.zet_rank(self.bot.repo, rsn, rank, vastzetten, str(ctx.author.id))
        await ctx.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"🎖️ {ctx.author.mention}: {uitkomst.boodschap}")

    @zet_rank.autocomplete("rank")
    async def _rank_autocomplete(self, interaction: discord.Interaction, huidig: str):
        tiers = await self.bot.repo.rank_tiers()
        return [app_commands.Choice(name=t.name, value=t.name)
                for t in tiers if huidig.lower() in t.name.lower()][:25]


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Koppelen(bot))
