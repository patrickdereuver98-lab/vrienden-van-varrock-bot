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
    for verwacht in ("top", "regels", "welkomtest", "event", "status", "config", "koppel", "sync", "vvv", "wopets"):
        assert verwacht in namen


def test_help_volgt_de_commandolijst_en_rechten():
    from src.cogs.admin import help_regels, veld_blokken

    async def laad():
        config = Config("x", None, "https://x.supabase.co", "s", None, "gemini-2.5-flash", None, "test", "INFO")
        bot = VvvBot(config, repo=None, wom=None, gemini=None)
        for cog in COGS:
            await bot.load_extension(cog)
        regels = help_regels(bot.commands)
        for cog in list(bot.cogs):
            await bot.remove_cog(cog)
        return regels

    regels = asyncio.run(laad())
    groep = {r.split(" · ")[0]: g for r, g in regels}
    assert groep["`/koppel`"] == "leden"
    assert groep["`/zetrank`"] == "staff"
    assert groep["`/event nieuw`"] == "staff"
    assert groep["`/event lijst`"] == "leden"
    assert groep["`/bingo kaart`"] == "leden"
    assert groep["`/bingo team`"] == "staff"
    assert groep["`/config kanaal`"] == "beheer"
    assert groep["`/testmodus`"] == "beheer"
    assert groep["`/vvv`"] == "leden"
    assert "`/help`" not in groep
    assert not any("(Staff)" in r for r, _ in regels)
    for g in ("leden", "staff", "beheer"):
        assert all(len(b) <= 1024 for b in veld_blokken([r for r, x in regels if x == g]))
