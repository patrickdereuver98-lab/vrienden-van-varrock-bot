"""/vvv: snelmenu met knoppen voor wat leden het vaakst opvragen. Alles alleen voor jou zichtbaar.

Dun: elke knop vraagt de inhoud op bij de module die er al over gaat. Is een module niet geladen,
dan valt die knop weg.
"""

from __future__ import annotations

from discord.ext import commands

from src.bot.knoppen import GEEN_MENTIONS, MenuKeuze, Snelmenu
from src.bot.vvv_bot import VvvBot

# (label, emoji, module, methode); de methode krijgt de gebruiker en geeft een Inhoud terug.
KNOPPEN = (
    ("Mijn rank", "🎖️", "Koppelen", "rank_inhoud"),
    ("Events", "📅", "Events", "lijst_inhoud"),
    ("Bingokaart", "🎯", "Bingo", "kaart_inhoud"),
    ("Top 10", "🏆", "Leaderboard", "top_inhoud_voor"),
    ("Regels", "📜", "Welkom", "regels_inhoud"),
    ("Alle commando's", "❔", "Admin", "help_inhoud"),
)


class SnelmenuCog(commands.Cog, name="Snelmenu"):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot

    def keuzes(self) -> list[MenuKeuze]:
        uit = []
        for label, emoji, module, methode in KNOPPEN:
            cog = self.bot.get_cog(module)
            maak = getattr(cog, methode, None) if cog is not None else None
            if maak is not None:
                uit.append(MenuKeuze(label, emoji, maak))
        return uit

    @commands.hybrid_command(name="vvv", aliases=["menu"], description="Snelmenu: rank, events, bingo, top en regels")
    async def vvv(self, ctx: commands.Context) -> None:
        await ctx.send("Waar wil je naar kijken?", view=Snelmenu(ctx.author.id, self.keuzes()), ephemeral=True,
                       allowed_mentions=GEEN_MENTIONS)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(SnelmenuCog(bot))
