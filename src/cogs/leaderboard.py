"""leaderboard (/leaderboard en met prefix): hall of fame en laatste winnaars van BOTW/SOTW. Dun."""

from __future__ import annotations

from discord import app_commands, utils
from discord.ext import commands

from src.bot.commando import keuze_waarde
from src.bot.vvv_bot import VvvBot, embed
from src.services.leaderboard import hall_of_fame, hof_tekst, recente_tekst, recente_winnaars, sinds
from src.services.wiel_engine import jagers_uit, leaderboard_regels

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
        waarde = keuze_waarde(soort, SOORTEN) or "alles"
        await ctx.send(**await self.top_inhoud(None if waarde == "alles" else waarde))

    async def top_inhoud(self, filter_type: str | None = None) -> dict:
        """Hall of fame en laatste winnaars; ook voor het snelmenu /vvv."""
        inst = await self.bot.instellingen()
        alle = sinds(await self.bot.repo.winnaars(), inst.leaderboard_vanaf)
        gefilterd = [w for w in alle if filter_type is None or w.event_type == filter_type]

        titel = f"🏆 Leaderboard {filter_type or 'BOTW & SOTW'}"
        e = embed(titel, hof_tekst(hall_of_fame(gefilterd))[:4000])
        e.add_field(name="Laatste winnaars", inline=False,
                    value=recente_tekst(recente_winnaars(gefilterd), inst.timezone)[:1024])
        if filter_type is None:  # pets van het wiel staan los van de BOTW/SOTW-telling
            winsten = await self.bot.repo.wiel_winsten()
            if winsten:
                namen = await self.bot.repo.primaire_rsns([str(w["member_id"]) for w in winsten if w.get("member_id")])
                e.add_field(name="🎡 Wheel of Pets", inline=False,
                            value=leaderboard_regels(jagers_uit(winsten, namen, utils.escape_markdown)))
        e.set_footer(text="Winst = 1e plek · podium = top 3")
        return {"embed": e}

    async def top_inhoud_voor(self, _gebruiker=None) -> dict:
        """Snelmenu /vvv: BOTW en SOTW samen."""
        return await self.top_inhoud()


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Leaderboard(bot))
