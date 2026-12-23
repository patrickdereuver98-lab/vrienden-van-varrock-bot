import asyncio
from types import SimpleNamespace

import pytest

from src.services.event_engine import met_ping
from src.bot.vvv_bot import VvvBot
from src.cogs.taken import Taken
from src.services.instellingen import Instellingen


class Kanaal:
    def __init__(self):
        self.verstuurd = []

    async def send(self, **velden):
        self.verstuurd.append(velden)
        return velden


def _stuur(test_mode, ping):
    kanaal = Kanaal()

    async def _kanaal(_id):
        return kanaal

    asyncio.run(VvvBot.stuur(SimpleNamespace(_kanaal=_kanaal), "events", None,
                             instellingen=Instellingen(test_mode=test_mode), ping_rol=ping))
    return kanaal.verstuurd[0]


def test_ping_alleen_de_gekozen_rol():
    uit = _stuur(False, "123456789")
    assert uit["content"] == "<@&123456789>"
    assert [r.id for r in uit["allowed_mentions"].roles] == [123456789]
    assert uit["allowed_mentions"].everyone is False


def test_geen_ping_in_testmodus():
    uit = _stuur(True, "123456789")
    assert uit["allowed_mentions"].roles is False


def test_geen_dm_in_testmodus():
    with pytest.raises(RuntimeError, match="testmodus"):
        asyncio.run(Taken._dm_lid(SimpleNamespace(), "id", "hallo", Instellingen(test_mode=True)))


def test_ping_blijft_binnen_de_discordlimiet():
    bericht = met_ping("x" * 2000, "123456789012345678")
    assert bericht.startswith("<@&123456789012345678>\n") and len(bericht) == 2000
    assert met_ping("tekst", "") == "tekst"
