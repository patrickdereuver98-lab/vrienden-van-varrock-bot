"""Kanaallijst voor het dashboard: kanalen die de bot niet mag zien (Discord toont ze als ___hidden___) vallen weg."""

from types import SimpleNamespace

from src.cogs.polls import Polls


def kanaal(kid, naam, zichtbaar, cat=None, pos=0):
    return SimpleNamespace(id=kid, name=naam, position=pos, category=cat,
                           permissions_for=lambda _m, z=zichtbaar: SimpleNamespace(view_channel=z))


async def test_verborgen_kanalen_en_categorieen_vallen_weg():
    open_cat = SimpleNamespace(name="Info", position=0, permissions_for=lambda _m: SimpleNamespace(view_channel=True))
    dicht_cat = SimpleNamespace(name="___hidden___", position=1,
                                permissions_for=lambda _m: SimpleNamespace(view_channel=False))
    guild = SimpleNamespace(
        me=object(), emojis=[], roles=[],
        text_channels=[kanaal(1, "welkom", True, open_cat), kanaal(2, "___hidden___", False, dicht_cat),
                       kanaal(3, "bot-test", True, dicht_cat, 1)],
    )
    opgeslagen: dict = {}

    async def zet_instelling(k, v):
        opgeslagen[k] = v

    polls = Polls.__new__(Polls)
    polls.bot = SimpleNamespace(guilds=[guild], guild=lambda: guild, gemini=SimpleNamespace(server_emojis=None),
                                repo=SimpleNamespace(zet_instelling=zet_instelling))
    resultaat = await polls.ververs_serverlijsten()
    assert polls.bot.gemini.server_emojis == []

    assert [k["naam"] for k in opgeslagen["server_kanalen"]] == ["welkom", "bot-test"]
    assert opgeslagen["server_kanalen"][1]["categorie"] == ""  # categorie zelf is verborgen
    assert opgeslagen["server_kanalen_verborgen"] == 1
    assert "1 kanalen kan de bot niet zien" in resultaat
