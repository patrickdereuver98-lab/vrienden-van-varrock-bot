"""/leaderboard: hall of fame en laatste winnaars van BOTW/SOTW. Dun."""

from __future__ import annotations

import discord
from discord import app_commands
from discord.ext import commands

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

    @app_commands.command(name="leaderboard", description="Wie won de meeste BOTW's en SOTW's?")
    @app_commands.describe(soort="Alle events, alleen BOTW of alleen SOTW")
    @app_commands.choices(soort=SOORTEN)
    async def leaderboard(self, interaction: discord.Interaction,
                          soort: app_commands.Choice[str] | None = None) -> None:
        await interaction.response.defer(thinking=True)
        inst = await self.bot.instellingen()
        filter_type = soort.value if soort and soort.value != "alles" else None
        alle = await self.bot.repo.winnaars()
        gefilterd = [w for w in alle if filter_type is None or w.event_type == filter_type]

        titel = f"🏆 Leaderboard {filter_type or 'BOTW & SOTW'}"
        e = embed(titel, hof_tekst(hall_of_fame(gefilterd))[:4000])
        e.add_field(name="Laatste winnaars", inline=False,
                    value=recente_tekst(recente_winnaars(gefilterd), inst.timezone)[:1024])
        e.set_footer(text="Winst = 1e plek · podium = top 3")
        await interaction.followup.send(embed=e)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Leaderboard(bot))
