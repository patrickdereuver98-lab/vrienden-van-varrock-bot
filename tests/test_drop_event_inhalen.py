"""Screenshots inhalen na een storing: alleen wat op tijd was, één keer, en de uitslag wacht er niet eeuwig op."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import discord

from src.cogs.drop_events import DropEvents

START = datetime(2026, 12, 20, 19, 30, tzinfo=timezone.utc)
EIND = START + timedelta(hours=1)
EVENT = {"id": "e1", "title": "Barrows", "status": "actief", "starts_at": START.isoformat(),
         "ends_at": EIND.isoformat(), "inlever_kanaal_id": "5", "regels": {"items": ["Dharok's helm"]}}
INST = SimpleNamespace(test_mode=False, kanalen={}, reminder_minutes=30)


def _bericht(nr):
    return SimpleNamespace(id=nr, author=SimpleNamespace(bot=False, id=1000 + nr), webhook_id=None,
                           embeds=[], reactions=[], attachments=[SimpleNamespace(content_type="image/png", size=10)])


def _cog(berichten, rijen, fout=None):
    cog = DropEvents.__new__(DropEvents)
    cog.gevraagd, cog.behandeld, cog.uitslagen = [], [], 0
    kanaal = MagicMock(spec=discord.TextChannel)

    async def history(**kw):
        cog.gevraagd.append(kw)
        if fout:
            raise fout
        for b in berichten:
            yield b
    kanaal.history = history

    async def _kanaal(_id):
        return kanaal

    async def drop_inzendingen(_id):
        return rijen

    async def event(_id):
        return EVENT

    async def niets(*_a, **_k):
        return None

    async def behandel(m, _bijlagen, _event, _inst):
        cog.behandeld.append(m.id)
        rijen.append({"message_id": str(m.id), "status": "goedgekeurd"})

    async def uitslag(*_a):
        cog.uitslagen += 1
    cog.bot = SimpleNamespace(_kanaal=_kanaal, user=SimpleNamespace(id=1),
                              repo=SimpleNamespace(drop_inzendingen=drop_inzendingen, event=event))
    cog.service = SimpleNamespace(ruim_hangende_op=niets)
    cog._behandeld, cog._ingehaald, cog._eindcheck, cog._bezig = set(), set(), set(), {}
    cog._start = cog._start_bijwerken = cog._kort_bericht = niets
    cog._agenda = cog._prijzen = cog._meld_staffbesluiten = cog._werk_stand_bij = niets
    cog._behandel, cog._uitslag = behandel, uitslag
    return cog


async def test_na_sluiten_nog_inhalen_voor_de_uitslag():
    cog = _cog([_bericht(1), _bericht(2)], [{"message_id": "1", "status": "goedgekeurd"}])
    await cog._verwerk(EVENT, INST, EIND + timedelta(hours=1))
    assert cog.behandeld == [2] and cog.uitslagen == 1
    assert cog.gevraagd[0]["after"] == START and cog.gevraagd[0]["before"] >= EIND


async def test_hapering_krijgt_voor_de_uitslag_nog_een_kans():
    berichten = [_bericht(1)]
    cog = _cog(berichten, [])
    await cog._verwerk(EVENT, INST, START + timedelta(minutes=5))
    berichten.append(_bericht(2))  # geplaatst terwijl de database niet bereikbaar was
    await cog._verwerk(EVENT, INST, START + timedelta(minutes=10))
    assert cog.behandeld == [1] and cog.uitslagen == 0
    await cog._verwerk(EVENT, INST, EIND + timedelta(hours=1))
    assert cog.behandeld == [1, 2] and cog.uitslagen == 1


async def test_zonder_leesrecht_komt_de_uitslag_er_toch():
    geen = discord.Forbidden(SimpleNamespace(status=403, reason="Forbidden"), "Missing Access")
    cog = _cog([], [], fout=geen)
    await cog._verwerk(EVENT, INST, EIND + timedelta(hours=1))
    assert cog.uitslagen == 1
