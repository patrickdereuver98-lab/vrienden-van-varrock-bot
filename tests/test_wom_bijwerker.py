"""Spelers bijwerken op Wise Old Man, zodat nieuwe 99's niet blijven liggen."""

import asyncio
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from src.services.wom_bijwerker import PER_RONDE, WomBijwerker, te_updaten
from src.services.wom_client import WomClient, WomLid, WomPauze

NU = datetime(2026, 12, 26, 12, tzinfo=timezone.utc)


def _lid(i, uren_geleden):
    op = None if uren_geleden is None else NU - timedelta(hours=uren_geleden)
    return WomLid(i, f"speler {i}", f"Speler {i}", None, None, op)


def test_alleen_verouderde_spelers_langst_geleden_eerst():
    leden = [_lid(1, 7), _lid(2, 1), _lid(3, 48), _lid(4, None), _lid(5, 9)]
    geprobeerd = {5: NU - timedelta(hours=1)}
    assert [lid.player_id for lid in te_updaten(leden, NU, geprobeerd)] == [4, 3, 1]


class NepWom:
    def __init__(self, leden):
        self.leden, self.bijgewerkt, self.lijsten = leden, [], 0

    async def groepsleden(self, group_id):
        self.lijsten += 1
        return self.leden

    async def werk_speler_bij(self, username):
        self.bijgewerkt.append(username)
        return username != "speler 1"


def test_een_paar_per_ronde_en_een_mislukte_niet_meteen_opnieuw():
    wom, bijwerker = NepWom([_lid(1, 20), _lid(2, 10), _lid(3, 8)]), WomBijwerker()

    async def run():
        assert await bijwerker.ronde(wom, 1, NU) == PER_RONDE - 1
        assert await bijwerker.ronde(wom, 1, NU) == 1
        assert await bijwerker.ronde(wom, 1, NU + timedelta(minutes=5)) == 0
        assert wom.lijsten == 1
        assert await bijwerker.ronde(wom, 1, NU + timedelta(minutes=31)) == 0

    asyncio.run(run())
    assert wom.bijgewerkt == ["speler 1", "speler 2", "speler 3"] and wom.lijsten == 2


def test_wachtrij_wordt_elk_half_uur_ververst():
    wom, bijwerker = NepWom([_lid(i, 20) for i in range(5)]), WomBijwerker()

    async def run():
        await bijwerker.ronde(wom, 1, NU)
        wom.leden = [_lid(i, 0) for i in range(5)]  # intussen door de plugin bijgewerkt
        assert await bijwerker.ronde(wom, 1, NU + timedelta(minutes=31)) == 0

    asyncio.run(run())
    assert wom.lijsten == 2 and len(wom.bijgewerkt) == PER_RONDE


def _client(status, retry_after=None):
    gezien = []

    def handler(verzoek):
        gezien.append((verzoek.method, verzoek.url.raw_path.decode()))
        return httpx.Response(status, json={}, headers={"retry-after": retry_after} if retry_after else {})

    c = WomClient(transport=httpx.MockTransport(handler))
    c._min_interval = 0
    return c, gezien


@pytest.mark.parametrize("status, gelukt", [(200, True), (400, False), (500, False)])
def test_bijwerken_een_poging_zonder_algemene_pauze(status, gelukt):
    async def run():
        c, gezien = _client(status)
        assert await c.werk_speler_bij("gs 13") is gelukt
        assert gezien == [("POST", "/v2/players/gs%2013")] and c.pauze_resterend == 0
        await c.sluit()
    asyncio.run(run())


def test_speler_net_bijgewerkt_pauzeert_niets():
    async def run():
        c, _ = _client(429, "45")
        assert await c.werk_speler_bij("a") is False and c.pauze_resterend == 0
        await c.sluit()
    asyncio.run(run())


def test_429_bij_bijwerken_pauzeert_alles():
    async def run():
        c, gezien = _client(429)
        with pytest.raises(WomPauze):
            await c.werk_speler_bij("a")
        with pytest.raises(WomPauze):
            await c.werk_speler_bij("b")
        assert len(gezien) == 1
        await c.sluit()
    asyncio.run(run())
