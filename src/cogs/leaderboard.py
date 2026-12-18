"""leaderboard (/leaderboard en met prefix): hall of fame en laatste winnaars van BOTW/SOTW. Dun."""

from __future__ import annotations

from discord import app_commands
from discord.ext import commands

from src.bot.commando import keuze_waarde
from src.bot.vvv_bot import VvvBot, embed
from src.services.leaderboard import hall_of_fame, hof_tekst, recente_tekst, recente_winnaars

SOORTEN = [
    app_commands.Choice(name="Alles", value="alles"),
    app_commands.Choice(name="Boss of the Week (BOTW)", value="BOTW"),
    app_commands.Choice(name="Skill of the Week (SOTW)", value="SOTW"),
]


class Leaderboard(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot

    @commands.hybrid_command(name="top", aliases=["leaderboard", "lb"], description="Meeste BOTW/SOTW-winsten")
    @app_commands.describe(soort="Alle events, alleen BOTW of alleen SOTW")
    @app_commands.choices(soort=SOORTEN)
    async def leaderboard(self, ctx: commands.Context,
                          soort: str | None = None) -> None:
        await ctx.defer()
        inst = await self.bot.instellingen()
        waarde = keuze_waarde(soort, SOORTEN) or "alles"
        filter_type = None if waarde == "alles" else waarde
        alle = await self.bot.repo.winnaars()
        gefilterd = [w for w in alle if filter_type is None or w.event_type == filter_type]

        titel = f"🏆 Leaderboard {filter_type or 'BOTW & SOTW'}"
        e = embed(titel, hof_tekst(hall_of_fame(gefilterd))[:4000])
        e.add_field(name="Laatste winnaars", inline=False,
                    value=recente_tekst(recente_winnaars(gefilterd), inst.timezone)[:1024])
        e.set_footer(text="Winst = 1e plek · podium = top 3")
        await ctx.send(embed=e)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Leaderboard(bot))
