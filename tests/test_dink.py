"""Drops via Dink: alleen met een bekend item en een plaatje bij Discord, en staff beslist altijd."""

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from src.cogs.drop_events import DropEvents, _inzendingen
from src.services.dink import DinkDrop, haal_plaatje, lees_dink
from src.services.drop_event_engine import regels_uit_json
from src.services.drop_event_service import MAX_DINK_PER_SPELER, DropEventService
from tests.test_drop_event_service import EVENT, NepRepo

ITEMS = ["Dharok's helm"]
PLAATJE = "https://cdn.discordapp.com/attachments/1/2/lootImage.png?ex=1"


def _embed(**extra):
    return {"author": {"name": "Pietje"}, "title": "Loot Drop",
            "description": "Pietje has looted: 1 x [Dharok’s Helm](https://wiki) from [Barrows](https://wiki)",
            "image": {"url": PLAATJE}, **extra}


def test_leest_speler_en_plaatje():
    drop = lees_dink([_embed()], ITEMS)
    assert drop is not None and drop == DinkDrop("Pietje", PLAATJE, ("Dharok's helm",))


@pytest.mark.parametrize("embed", [
    _embed(description="1 x Coal"),                                   # geen item van dit event
    _embed(image={"url": "https://voorbeeld.nl/lootImage.png"}),      # plaatje van buiten Discord
    _embed(image={"url": "https://cdn.discordapp.com@voorbeeld.nl/a.png"}),
    _embed(image={"url": "http://cdn.discordapp.com/a.png"}),
    _embed(image=None),
    _embed(author={"name": "@everyone gratis gp"}),                   # geen RSN
])
def test_andere_berichten_tellen_niet(embed):
    assert lees_dink([embed], ITEMS) is None


def test_plaatje_van_elders_wordt_niet_opgehaald():
    with pytest.raises(ValueError):
        asyncio.run(haal_plaatje("http://169.254.169.254/latest", {"image/png"}, 10))


def _bericht(webhook=9):
    return SimpleNamespace(author=SimpleNamespace(bot=True), webhook_id=webhook, attachments=[],
                           embeds=[SimpleNamespace(to_dict=_embed)])


def test_alleen_webhooks_en_alleen_als_het_event_het_toestaat():
    uit, aan = regels_uit_json({"items": ITEMS}), regels_uit_json({"items": ITEMS, "dink": True})
    assert _inzendingen(_bericht(), uit) == []
    assert _inzendingen(_bericht(webhook=None), aan) == []  # een andere bot
    [drop] = _inzendingen(_bericht(), aan)
    assert isinstance(drop, DinkDrop) and drop.rsn == "Pietje"


class DinkRepo(NepRepo):
    async def account_op_rsn(self, rsn):
        return {"rsn": "Pietje", "member_id": "m1"} if rsn == "pietje" else None


def _verwerk(repo, rsn="Pietje", data=b"x"):
    async def haal():
        return data, "image/png"
    # Zonder Gemini: de AI kijkt niet mee, dus zou het hier stukgaan als dat toch gebeurde.
    return asyncio.run(DropEventService(repo, None).verwerk_dink(
        EVENT, DinkDrop(rsn, PLAATJE, ("Dharok's helm",)), haal, channel_id="c", message_id="m",
        geplaatst_op=datetime(2026, 12, 20, 19, 50, tzinfo=timezone.utc)))


def test_drop_staat_klaar_voor_staff_en_hangt_aan_het_lid():
    repo = DinkRepo()
    assert _verwerk(repo).soort == "twijfel"
    rij = repo.rijen[0]
    assert (rij["status"], rij["bron"], rij["member_id"], rij["rsn"]) == ("twijfel", "dink", "m1", "Pietje")
    assert rij["items"] == [{"naam": "Dharok's helm", "aantal": 1}] and rij["bestand"] == "events/e1/i0.png"
    assert "discord_id" not in rij and "al ingeleverd" not in rij["reden"]
    assert _verwerk(repo).soort == "dubbel"


def test_staff_ziet_dat_hetzelfde_item_er_al_staat():
    repo = DinkRepo()
    _verwerk(repo)
    assert "al ingeleverd" in _verwerk(repo, data=b"y").reden
    assert "al ingeleverd" in repo.rijen[1]["controles"][-1]["tekst"]
    onbekend = _verwerk(repo, "Vreemde", data=b"z").reden
    assert "al ingeleverd" not in onbekend and "niet in de ledenlijst" in onbekend


def test_volplempen_stopt_bij_de_grens():
    repo = DinkRepo()
    for i in range(MAX_DINK_PER_SPELER):
        _verwerk(repo, data=str(i).encode())
    assert _verwerk(repo, data=b"nog een").soort == "vol"
    assert len(repo.rijen) == MAX_DINK_PER_SPELER


def _cog(rijen):
    cog = DropEvents.__new__(DropEvents)
    cog.gewist, cog.bijgewerkt = [], []

    async def van_bericht(_id):
        return rijen

    async def event(_id):
        return {"id": "e1", "status": "actief"}

    async def wis(message_id):
        cog.gewist.append(message_id)
        return 0

    async def werk_bij(rij_id, velden):
        cog.bijgewerkt.append(rij_id)

    async def niets(*_a, **_k):
        return None

    async def instellingen():
        return SimpleNamespace()
    cog.bot = SimpleNamespace(user=SimpleNamespace(id=1), _kanaal=niets, instellingen=instellingen)
    cog.bot.repo = SimpleNamespace(drop_inzendingen_van_bericht=van_bericht, event=event,
                                   verwijder_drop_inzendingen=wis, werk_drop_inzending_bij=werk_bij)
    cog._behandeld = set()
    return cog


def test_bericht_wissen_wist_een_dink_inzending_niet():
    for bron, gewist in (("dink", []), ("discord", ["5"])):
        cog = _cog([{"id": "i1", "event_id": "e1", "status": "goedgekeurd", "bron": bron}])
        asyncio.run(cog.on_raw_message_delete(SimpleNamespace(guild_id=1, message_id=5, channel_id=2,
                                                              cached_message=None)))
        assert cog.gewist == gewist


def test_vinkje_in_discord_keurt_een_dink_drop_niet_goed(monkeypatch):
    monkeypatch.setattr("src.cogs.drop_events.is_staff", lambda *_a: True)
    cog = _cog([{"id": "i1", "event_id": "e1", "status": "twijfel", "bron": "dink",
                 "items": [{"naam": "Dharok's helm", "aantal": 1}]}])
    lid = SimpleNamespace(bot=False, display_name="Staff")
    asyncio.run(cog.on_raw_reaction_add(SimpleNamespace(
        guild_id=1, channel_id=2, message_id=5, user_id=7, emoji="✅", member=lid)))
    assert not cog.bijgewerkt
