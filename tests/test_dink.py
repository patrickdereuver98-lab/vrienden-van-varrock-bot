"""Drops via Dink: alleen met een bekend item en een plaatje bij Discord, en staff beslist altijd."""

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from src.cogs.drop_events import DinkBeeld, _inzendingen
from src.services.dink import haal_plaatje, lees_dink
from src.services.drop_event_engine import regels_uit_json
from src.services.drop_event_service import DropEventService
from tests.test_drop_event_service import EVENT, GOED, NepGemini, NepRepo

ITEMS = ["Dharok's helm"]
PLAATJE = "https://cdn.discordapp.com/attachments/1/2/lootImage.png?ex=1"


def _embed(**extra):
    return {"author": {"name": "Pietje"}, "title": "Loot Drop",
            "description": "Pietje has looted: 1 x [Dharok’s Helm](https://wiki) from [Barrows](https://wiki)",
            "image": {"url": PLAATJE}, **extra}


def test_leest_speler_en_plaatje():
    drop = lees_dink([_embed()], ITEMS)
    assert drop is not None and (drop.rsn, drop.plaatje) == ("Pietje", PLAATJE)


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
    [beeld] = _inzendingen(_bericht(), aan)
    assert isinstance(beeld, DinkBeeld) and beeld.rsn == "Pietje"


def _verwerk(repo, rsn, data=b"x"):
    return asyncio.run(DropEventService(repo, NepGemini(GOED)).verwerk(
        EVENT, data=data, mime="image/png", discord_id=None, naam=rsn, channel_id="c", message_id="m",
        geplaatst_op=datetime(2026, 12, 20, 19, 50, tzinfo=timezone.utc), dink_rsn=rsn))


def test_ook_een_perfecte_drop_gaat_naar_staff_en_hangt_aan_het_lid():
    repo = NepRepo()
    u = _verwerk(repo, "Pietje")
    assert u.soort == "twijfel" and u.reden.startswith("Via Dink voor Pietje.")
    rij = repo.rijen[0]
    assert (rij["member_id"], rij["discord_id"], rij["rsn"]) == ("m1", "1", "Pietje")
    assert rij["items"] == [{"naam": "Dharok's helm", "aantal": 1}] and "beoordeeld_door" not in rij


def test_onbekende_spelers_worden_niet_voor_dezelfde_gehouden():
    repo = NepRepo()
    _verwerk(repo, "Vreemde")
    _verwerk(repo, "Ander", data=b"y")
    assert [r["member_id"] for r in repo.rijen] == [None, None]
    assert "dubbel" not in {c["naam"] for c in repo.rijen[1]["controles"] if c["uitkomst"] != "goed"}
