"""Een geplaatste felicitatie krijgt een betere tekst, eenmalig en zonder nieuw bericht."""

import asyncio
from types import SimpleNamespace

import discord

from src.cogs.progression import MELDING_CORRECTIES, Progressie


def test_correctie_bewerkt_de_embed_en_maakt_de_lijst_leeg():
    bewerkt: list[discord.Embed] = []
    inst = {MELDING_CORRECTIES: [{"kanaal": "1", "bericht": "2", "tekst": "Beter"},
                                 {"kanaal": "1", "bericht": "3"}]}
    logs: list[str] = []

    async def edit(embed):
        bewerkt.append(embed)

    async def fetch_message(_):
        return SimpleNamespace(embeds=[discord.Embed(title="99 Herblore", description="Oud")], edit=edit)

    async def kanaal(_):
        return SimpleNamespace(fetch_message=fetch_message)

    async def instelling(key):
        return inst.get(key)

    async def zet_instelling(key, waarde):
        inst[key] = waarde

    async def log(tekst, niveau):
        logs.append(tekst)

    repo = SimpleNamespace(instelling=instelling, zet_instelling=zet_instelling, log=log)
    cog = SimpleNamespace(bot=SimpleNamespace(repo=repo, _kanaal=kanaal))
    asyncio.run(Progressie._corrigeer_meldingen(cog))

    assert [(e.title, e.description) for e in bewerkt] == [("99 Herblore", "Beter")]
    assert inst[MELDING_CORRECTIES] == [] and len(logs) == 1


def test_correctie_van_gewone_tekst_pingt_niemand():
    bewerkt: list[dict] = []
    inst = {MELDING_CORRECTIES: [{"kanaal": "1", "bericht": "2", "tekst": "Beter"}]}

    async def edit(**velden):
        bewerkt.append(velden)

    async def fetch_message(_):
        return SimpleNamespace(embeds=[], edit=edit)

    async def kanaal(_):
        return SimpleNamespace(fetch_message=fetch_message)

    async def instelling(key):
        return inst.get(key)

    async def zet_instelling(key, waarde):
        inst[key] = waarde

    repo = SimpleNamespace(instelling=instelling, zet_instelling=zet_instelling)
    asyncio.run(Progressie._corrigeer_meldingen(SimpleNamespace(bot=SimpleNamespace(repo=repo, _kanaal=kanaal))))

    assert bewerkt[0]["content"] == "Beter" and bewerkt[0]["allowed_mentions"].to_dict() == {"parse": []}
    assert inst[MELDING_CORRECTIES] == []
