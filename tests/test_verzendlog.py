import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import discord

from src.cogs.verzendlog import Verzendlog
from src.services.verzendlog_engine import MAX_TEKST, bericht_tekst


def test_tekst_embed_en_bijlage_staan_onder_elkaar():
    e = discord.Embed(title="Regels", description="Wees aardig.")
    e.add_field(name="Ranks", value="Vraag staff.")
    e.set_footer(text="VvV")
    assert bericht_tekst("Welkom!", [e.to_dict()], ["kaart.png"]) == (
        "Welkom!\n\n**Regels**\nWees aardig.\n**Ranks**\nVraag staff.\nVvV\n\n📎 kaart.png")


def test_leeg_en_te_lang():
    assert bericht_tekst(None) == ""
    assert len(bericht_tekst("a" * (MAX_TEKST + 50))) == MAX_TEKST


class Repo:
    def __init__(self):
        self.rijen, self.bewerkt = [], []

    async def bewaar_verzonden(self, rij):
        self.rijen.append(rij)

    async def werk_verzonden_bij(self, message_id, tekst, op):
        self.bewerkt.append((message_id, tekst, op))
        return True


def bericht(kanaal, auteur=1, ephemeral=False, loading=False, soort=discord.MessageType.default):
    return SimpleNamespace(id=10, author=SimpleNamespace(id=auteur), type=soort, channel=kanaal, content="Hoi",
                           embeds=[], attachments=[], created_at=datetime(2026, 12, 26, tzinfo=timezone.utc),
                           flags=SimpleNamespace(ephemeral=ephemeral, loading=loading))


def cog():
    c = Verzendlog.__new__(Verzendlog)
    async def fetch_channel(_id):
        return SimpleNamespace(recipient=SimpleNamespace(id=7, display_name="Zezima"))

    c.bot = SimpleNamespace(user=SimpleNamespace(id=1), repo=Repo(), fetch_channel=fetch_channel)
    return c


def test_dm_en_kanaal_apart_en_de_rest_overgeslagen():
    c = cog()
    dm = discord.DMChannel.__new__(discord.DMChannel)
    dm.id, dm.recipients = 5, []  # zo komt hij van de gateway: zonder ontvanger
    kanaal = SimpleNamespace(id=6, name="events")

    async def draai():
        for b in (bericht(dm), bericht(kanaal), bericht(kanaal, auteur=2), bericht(kanaal, ephemeral=True),
                  bericht(kanaal, loading=True), bericht(kanaal, soort=discord.MessageType.pins_add)):
            await c.on_message(b)

    asyncio.run(draai())
    assert [(r["soort"], r["kanaal_naam"], r["ontvanger_naam"]) for r in c.bot.repo.rijen] == [
        ("dm", None, "Zezima"), ("kanaal", "events", None)]


def test_alleen_een_echte_bewerking_werkt_het_log_bij():
    c = cog()

    def payload(**data):
        return SimpleNamespace(message_id=10, cached_message=None,
                               data={"author": {"id": "1"}, "content": "Nieuw", **data})

    async def draai():
        await c.on_raw_message_edit(payload(edited_timestamp=None))  # vastgepind
        await c.on_raw_message_edit(payload(edited_timestamp="2026-12-26T10:00:00+00:00"))

    asyncio.run(draai())
    assert c.bot.repo.bewerkt == [("10", "Nieuw", "2026-12-26T10:00:00+00:00")]


def test_antwoord_dat_alleen_de_vrager_ziet_komt_er_niet_in():
    c = cog()
    kanaal = SimpleNamespace(id=6, name="events")
    oud = SimpleNamespace(flags=SimpleNamespace(loading=True, ephemeral=True))
    payload = SimpleNamespace(message_id=10, cached_message=oud, data={"author": {"id": "1"}},
                              message=bericht(kanaal, ephemeral=True))
    asyncio.run(c.on_raw_message_edit(payload))
    assert c.bot.repo.rijen == []
