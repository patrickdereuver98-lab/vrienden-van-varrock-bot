"""De uitlees van #spaarpot: alleen op verzoek, en daarna staat de vraag weer uit."""

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import discord

from src.cogs.spaarpot_export import UITKOMST, VRAAG, SpaarpotExport

NU = datetime(2027, 1, 2, 12, tzinfo=timezone.utc)


def _draai(vraag):
    bericht = SimpleNamespace(
        id=1, created_at=NU, author=SimpleNamespace(display_name="Jan", bot=False), content="5M",
        attachments=[SimpleNamespace(url="https://cdn.discordapp.com/a.png")], reactions=[])

    async def geschiedenis(**_):
        yield bericht

    kanaal = MagicMock(spec=discord.TextChannel)
    kanaal.history = geschiedenis
    repo = SimpleNamespace(instelling=AsyncMock(return_value=vraag), zet_instelling=AsyncMock())
    bot = SimpleNamespace(
        repo=repo, _kanaal=AsyncMock(return_value=kanaal),
        instellingen=AsyncMock(return_value=SimpleNamespace(kanalen={"clanpot": 5})))
    cog = SpaarpotExport.__new__(SpaarpotExport)
    cog.bot = bot
    asyncio.run(cog.voer_uit(NU))
    return repo.zet_instelling.await_args_list


def test_zonder_vraag_gebeurt_er_niets():
    assert _draai(None) == [] and _draai(False) == []


def test_uitlees_wordt_bewaard_en_de_vraag_gaat_uit():
    uitkomst, uit = _draai({"maanden": 3})
    assert uitkomst.args[0] == UITKOMST
    assert uitkomst.args[1]["berichten"][0]["bijlagen"] == ["https://cdn.discordapp.com/a.png"]
    assert uit.args == (VRAAG, False)
