"""WOM-client: bij een rate limit meteen pauzeren in plaats van doorhameren."""

import asyncio

import httpx
import pytest

from src.services.demper import Demper
from src.services.wom_client import PAUZE_START, WomClient, WomPauze


def _client(antwoorden: list[int]) -> tuple[WomClient, list[str]]:
    gezien: list[str] = []

    def handler(verzoek: httpx.Request) -> httpx.Response:
        gezien.append(verzoek.url.path)
        status = antwoorden.pop(0) if antwoorden else 200
        return httpx.Response(status, json=[] if status == 200 else {"message": "te veel"})

    c = WomClient(transport=httpx.MockTransport(handler))
    c._min_interval = 0
    return c, gezien


def test_429_start_pauze_en_stopt_verzoeken():
    async def run():
        c, gezien = _client([429])
        with pytest.raises(WomPauze):
            await c._get("/groups/1")
        assert len(gezien) == 1
        assert c.pauze_resterend > PAUZE_START - 5
        with pytest.raises(WomPauze):
            await c._get("/groups/1")
        assert len(gezien) == 1  # tijdens de pauze geen nieuw verzoek
        await c.sluit()
    asyncio.run(run())


def test_pauze_verdubbelt_en_reset_na_succes():
    async def run():
        c, _ = _client([429, 429, 200])
        with pytest.raises(WomPauze):
            await c._get("/a")
        c._pauze_tot = 0
        with pytest.raises(WomPauze):
            await c._get("/a")
        assert c._pauze_duur == PAUZE_START * 2
        c._pauze_tot = 0
        assert await c._get("/a") == []
        assert c._pauze_duur == 0
        await c.sluit()
    asyncio.run(run())


def test_demper_laat_eens_per_interval_door():
    t = [0.0]
    d = Demper(interval=100, klok=lambda: t[0])
    assert d.mag("x") and not d.mag("x")
    t[0] = 50
    assert not d.mag("x") and d.mag("y")
    t[0] = 101
    assert d.mag("x")
    d.reset("x")
    assert d.mag("x")


def test_onbereikbaar_na_alle_pogingen_start_ook_pauze(monkeypatch):
    async def run():
        async def geen_slaap(_):
            return None
        monkeypatch.setattr(asyncio, "sleep", geen_slaap)
        c, gezien = _client([503, 503, 503, 503])
        with pytest.raises(WomPauze):
            await c._get("/groups/1")
        assert len(gezien) == 4
        assert c.pauze_resterend > 0
        with pytest.raises(WomPauze):
            await c._get("/groups/1/gained")
        assert len(gezien) == 4  # ook het event-pad wacht de pauze af
        await c.sluit()
    asyncio.run(run())


def test_wom_melding_is_leesbaar():
    from src.services.wom_client import wom_melding
    tekst = wom_melding(600)
    assert "10 min" in tekst and "WOM_API_KEY" in tekst and "/groups" not in tekst
