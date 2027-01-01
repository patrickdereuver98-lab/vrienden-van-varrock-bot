"""De webhook voor de melding dat de bot zelf weg is."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import discord

from src.cogs.bewaking import WEBHOOK_NAAM, Bewaking


def _cog(kanaal) -> Bewaking:
    cog = Bewaking.__new__(Bewaking)
    cog.bot = MagicMock()
    cog.bot.get_channel.return_value = kanaal
    cog.bot.repo.zet_uitval_webhook = AsyncMock()
    cog._inst = SimpleNamespace(kanaal_voor=lambda soort: 5)
    cog._webhook_stand = None
    return cog


def _kanaal(bestaand=()):
    kanaal = MagicMock(spec=discord.TextChannel)
    kanaal.webhooks = AsyncMock(return_value=list(bestaand))
    kanaal.create_webhook = AsyncMock(return_value=SimpleNamespace(url="nieuw"))
    return kanaal


def test_maakt_een_webhook_en_opnieuw_als_staff_hem_weghaalt():
    kanaal = _kanaal([SimpleNamespace(name="van iemand anders", token="x", url="ander")])
    cog = _cog(kanaal)
    asyncio.run(cog._zorg_voor_webhook())
    cog.bot.repo.zet_uitval_webhook.assert_awaited_once_with("5", "nieuw", None)
    kanaal.webhooks.return_value = [SimpleNamespace(name=WEBHOOK_NAAM, token="x", url="nieuw")]
    asyncio.run(cog._zorg_voor_webhook())  # niets veranderd: niet opnieuw schrijven
    cog.bot.repo.zet_uitval_webhook.assert_awaited_once()
    kanaal.webhooks.return_value = []
    kanaal.create_webhook.return_value = SimpleNamespace(url="nieuwer")
    asyncio.run(cog._zorg_voor_webhook())
    assert cog.bot.repo.zet_uitval_webhook.await_args.args == ("5", "nieuwer", None)


def test_gebruikt_de_eigen_webhook_opnieuw():
    kanaal = _kanaal([SimpleNamespace(name=WEBHOOK_NAAM, token="x", url="oud")])
    cog = _cog(kanaal)
    asyncio.run(cog._zorg_voor_webhook())
    kanaal.create_webhook.assert_not_awaited()
    cog.bot.repo.zet_uitval_webhook.assert_awaited_once_with("5", "oud", None)


def test_zonder_recht_staat_de_reden_er_en_probeert_hij_het_later_weer():
    kanaal = _kanaal()
    kanaal.webhooks.side_effect = discord.Forbidden(MagicMock(status=403, reason="x"), "x")
    cog = _cog(kanaal)
    for _ in range(2):
        asyncio.run(cog._zorg_voor_webhook())
    assert kanaal.webhooks.await_count == 2
    kanaal_id, url, reden = cog.bot.repo.zet_uitval_webhook.await_args.args
    assert (kanaal_id, url) == ("5", None) and "Webhooks beheren" in reden
