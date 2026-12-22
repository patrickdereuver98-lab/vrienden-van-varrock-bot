"""Wie meer screenshots in één bericht zet, krijgt ze allemaal geteld; /mijnrank toont eigen eventresultaten."""

import asyncio
from types import SimpleNamespace

from src.cogs.bingo import Bingo
from src.services.bingo_engine import Team
from src.services.bingo_service import Uitkomst
from src.services.koppel_service import eventtekst


def _bijlage():
    async def read():
        return b"x"
    return SimpleNamespace(content_type="image/png", size=10, read=read)


def _draai(uitkomsten, aantal):
    team = Team("t", "Rood", None, ())
    gezien: list = []
    antwoorden: list[str] = []
    reacties: list[str] = []

    async def niets(*a, **k):
        return None

    async def actieve():
        return SimpleNamespace(team=lambda _i: team)

    async def verwerk(_staat, **_k):
        u = uitkomsten[len(gezien)]
        gezien.append(u)
        if isinstance(u, Exception):
            raise u
        return Uitkomst(u, "reden", team)

    async def instellingen():
        return SimpleNamespace(test_mode=False, aan=lambda _f: True, kanaal_voor=lambda _k: 1,
                               bingo_max_per_dag=0, timezone="Europe/Amsterdam")

    async def reply(tekst, **_k):
        antwoorden.append(tekst)

    async def add_reaction(r):
        reacties.append(r)

    cog = Bingo.__new__(Bingo)
    cog.bot = SimpleNamespace(instellingen=instellingen, user=None, repo=SimpleNamespace(log=niets))
    cog.service = SimpleNamespace(actieve=actieve, verwerk=verwerk)
    cog._slot, cog._inlever = asyncio.Lock(), {}
    cog._kaartbestand = niets
    cog.werk_scorebord_bij = cog.werk_teaminfo_bij = niets
    bericht = SimpleNamespace(
        author=SimpleNamespace(bot=False, id=5, display_name="A", roles=[]), guild=object(),
        attachments=[_bijlage() for _ in range(aantal)], channel=SimpleNamespace(id=1), id=9,
        reply=reply, add_reaction=add_reaction, remove_reaction=niets)
    asyncio.run(cog.on_message(bericht))
    return len(gezien), antwoorden, reacties


def test_elke_screenshot_telt_en_er_komt_een_antwoord():
    aantal, antwoorden, reacties = _draai(["goedgekeurd", RuntimeError("stuk"), "twijfel"], 3)
    assert aantal == 3 and len(antwoorden) == 1
    assert antwoorden[0].count("\n") == 2 and antwoorden[0].startswith("1. ")
    assert reacties == ["⏳", "⚠️"]


def test_daglimiet_stopt_de_rest_en_meer_dan_vier_telt_niet():
    assert _draai(["limiet"], 3)[0] == 1
    assert _draai(["afgekeurd"] * 6, 6)[0] == 4


def test_eventresultaten_tellen_podium_zonder_losse_events():
    rijen = [{"positie": 1, "events": {"type": "BOTW"}}, {"positie": 3, "events": {"type": "SOTW"}},
             {"positie": 1, "events": {"type": "LOS"}}, {"positie": 7, "events": {"type": "BOTW"}}]
    assert eventtekst(rijen) == "\nEvents: **1x** gewonnen, **2x** in de top 3."
    assert eventtekst([]) == ""
