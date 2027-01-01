"""Spelers bijwerken op Wise Old Man, zodat nieuwe 99's niet blijven liggen."""

import asyncio
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from src.services.wom_bijwerker import PER_RONDE, WomBijwerker, te_updaten
from src.services.wom_client import WomClient, WomLid, WomPauze, WomStand

NU = datetime(2026, 12, 26, 12, tzinfo=timezone.utc)


def _lid(i, uren_geleden, gewijzigd_uren=None):
    op = None if uren_geleden is None else NU - timedelta(hours=uren_geleden)
    gewijzigd = None if gewijzigd_uren is None else NU - timedelta(hours=gewijzigd_uren)
    return WomLid(i, f"speler {i}", f"Speler {i}", None, None, op, gewijzigd)


def _stand(uren_geleden=0):
    return WomStand({"slayer": 99}, {"slayer": 13_034_431}, NU - timedelta(hours=uren_geleden))


def test_actief_en_bijna_99_elk_uur_de_rest_elke_zes_uur():
    leden = [_lid(1, 2, 3), _lid(2, 2, 100), _lid(3, 2, 100), _lid(4, 7, 100), _lid(5, 0.5, 1), _lid(6, None)]
    assert [lid.player_id for lid in te_updaten(leden, NU, {}, {3})] == [6, 1, 3, 4]


def test_mislukt_sneller_opnieuw_maar_niet_eindeloos():
    leden = [_lid(1, 30, 100)]
    probeerde = {1: NU - timedelta(minutes=40)}
    assert te_updaten(leden, NU, probeerde, mislukt={1: 1})
    assert not te_updaten(leden, NU, probeerde, mislukt={1: 4})


class NepWom:
    met_sleutel = False

    def __init__(self, leden, standen=None):
        self.leden, self.standen = leden, standen or {}
        self.bijgewerkt, self.opgehaald, self.lijsten = [], [], 0

    async def groepsleden(self, group_id):
        self.lijsten += 1
        return self.leden

    async def werk_speler_bij(self, username):
        self.bijgewerkt.append(username)
        return self.standen.get(username)

    async def speler_stand(self, username):
        self.opgehaald.append(username)
        return self.standen.get(username)


def test_een_paar_per_ronde_en_alleen_veranderde_spelers_terug():
    wom = NepWom([_lid(1, 20, 50), _lid(2, 10, 50), _lid(3, 8, 50)],
                 {"speler 1": _stand(), "speler 2": _stand(50)})
    bijwerker = WomBijwerker()

    async def run():
        assert list(await bijwerker.ronde(wom, 1, NU)) == [1]
        assert len(wom.bijgewerkt) == PER_RONDE
        assert await bijwerker.ronde(wom, 1, NU + timedelta(minutes=1)) == {}

    asyncio.run(run())
    assert wom.bijgewerkt == ["speler 1", "speler 2", "speler 3"] and wom.lijsten == 1


def test_door_de_plugin_bijgewerkt_wordt_binnen_vijf_minuten_opgehaald():
    wom, bijwerker = NepWom([_lid(1, 0, 3)], {"speler 1": _stand()}), WomBijwerker()

    async def run():
        assert await bijwerker.ronde(wom, 1, NU) == {}
        wom.leden = [_lid(1, 0, 0)]
        assert list(await bijwerker.ronde(wom, 1, NU + timedelta(minutes=5))) == [1]
        assert await bijwerker.ronde(wom, 1, NU + timedelta(minutes=10)) == {}

    asyncio.run(run())
    assert wom.opgehaald == ["speler 1"] and wom.bijgewerkt == []


SPELER = {"lastChangedAt": "2026-12-26T12:00:00.000Z",
          "latestSnapshot": {"data": {"skills": {"slayer": {"level": 99, "experience": 13034431}}}}}


def _client(status, retry_after=None):
    gezien = []

    def handler(verzoek):
        gezien.append((verzoek.method, verzoek.url.raw_path.decode()))
        return httpx.Response(status, json=SPELER, headers={"retry-after": retry_after} if retry_after else {})

    c = WomClient(transport=httpx.MockTransport(handler))
    c._min_interval = 0
    return c, gezien


@pytest.mark.parametrize("status, gelukt", [(200, True), (400, False), (500, False)])
def test_bijwerken_een_poging_zonder_algemene_pauze(status, gelukt):
    async def run():
        c, gezien = _client(status)
        assert bool(await c.werk_speler_bij("gs 13")) is gelukt
        assert gezien == [("POST", "/v2/players/gs%2013")] and c.pauze_resterend == 0
        await c.sluit()
    asyncio.run(run())


def test_speler_net_bijgewerkt_pauzeert_niets():
    async def run():
        c, _ = _client(429, "45")
        assert await c.werk_speler_bij("a") is None and c.pauze_resterend == 0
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
