"""Na aanhoudende 429's pauzeert de WOM-client in plaats van door te blijven kloppen."""

import asyncio

import httpx
import pytest

from src.services import wom_client
from src.services.wom_client import WomClient, WomFout


@pytest.fixture(autouse=True)
def geen_wachten(monkeypatch):
    async def snel(_):
        return None
    monkeypatch.setattr(wom_client.asyncio, "sleep", snel)


def test_pauze_na_429():
    verzoeken = []

    def antwoord(request: httpx.Request) -> httpx.Response:
        verzoeken.append(request.url.path)
        return httpx.Response(429)

    async def scenario():
        wom = WomClient(transport=httpx.MockTransport(antwoord), max_pogingen=2)
        with pytest.raises(WomFout, match="429"):
            await wom.groepsleden(1)
        assert len(verzoeken) == 2
        with pytest.raises(WomFout, match="pauze"):
            await wom.groepsleden(1)
        assert len(verzoeken) == 2  # tijdens de pauze geen nieuw verzoek
        await wom.sluit()

    asyncio.run(scenario())


def test_geen_pauze_bij_serverfout():
    def antwoord(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503)

    async def scenario():
        wom = WomClient(transport=httpx.MockTransport(antwoord), max_pogingen=1)
        for _ in range(2):
            with pytest.raises(WomFout, match="niet bereikbaar"):
                await wom.groepsleden(1)
        await wom.sluit()

    asyncio.run(scenario())
