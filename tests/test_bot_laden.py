"""Rooktest: alle cogs laden en registreren de verwachte slash-commands (zonder Discord-verbinding)."""

import asyncio

from src.bot.vvv_bot import COGS, VvvBot
from src.config import Config


def test_alle_cogs_laden_en_commands_bestaan():
    async def laad() -> set[str]:
        config = Config("x", None, "https://x.supabase.co", "s", None, "gemini-2.5-flash", None, "test", "INFO")
        bot = VvvBot(config, repo=None, wom=None, gemini=None)
        assert bot.intents.members  # nodig voor het welkomstbericht
        for cog in COGS:
            await bot.load_extension(cog)
        namen = {c.name for c in bot.tree.get_commands()}
        for cog in list(bot.cogs):
            await bot.remove_cog(cog)  # stopt de takenlussen netjes
        return namen

    namen = asyncio.run(laad())
    for verwacht in ("leaderboard", "regels", "welkom_test", "event", "status", "config", "koppel", "sync"):
        assert verwacht in namen
