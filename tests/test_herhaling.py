"""Wekelijks event: na afloop staat er precies één nieuw event klaar."""

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from postgrest.exceptions import APIError

from src.cogs.events import Events
from src.db.repository import Repository
from src.services.instellingen import uit_rijen

NU = datetime(2027, 1, 1, 22, tzinfo=timezone.utc)
OUD = {
    "id": "11111111-1111-1111-1111-111111111111", "type": "LOS", "title": "Clanavond", "metric": "",
    "status": "afgelopen", "starts_at": "2027-01-01T19:00:00+00:00", "ends_at": "2027-01-01T21:00:00+00:00",
    "prijzen": ["1M"], "aankondiging": "Elke vrijdag om 20:00", "teksten": None, "locatie": "world 444",
    "meedoen": True, "herhaal": True, "announce_message_id": 5, "discord_event_id": 6, "live_stand": {"regels": []},
}


class Repo(Repository):
    """Echte `herhaal_event`, met de databasestappen eruit."""

    def __init__(self, bestaat_al=False):
        self.bestaat_al, self.gemaakt, self.bijgewerkt, self.regels = bestaat_al, [], [], []

    async def te_herhalen_events(self):
        return [OUD]

    async def maak_event(self, velden):
        if self.bestaat_al:
            raise APIError({"code": "23505", "message": "bestaat al"})
        self.gemaakt.append(velden)
        return velden

    async def werk_event_bij(self, event_id, velden):
        self.bijgewerkt.append((event_id, velden))

    async def log(self, bericht, *_a, **_k):
        self.regels.append(bericht)


def _ronde(repo):
    cog = SimpleNamespace(bot=SimpleNamespace(repo=repo))
    asyncio.run(Events._herhaal(cog, uit_rijen({}), NU))


def test_volgende_event_neemt_opzet_over_en_niet_de_stand():
    repo = Repo()
    _ronde(repo)
    [nieuw] = repo.gemaakt
    assert datetime.fromisoformat(nieuw["starts_at"]) == datetime(2027, 1, 8, 19, tzinfo=timezone.utc)
    assert datetime.fromisoformat(nieuw["ends_at"]) - datetime.fromisoformat(nieuw["starts_at"]) == timedelta(hours=2)
    assert (nieuw["title"], nieuw["prijzen"], nieuw["meedoen"]) == ("Clanavond", ["1M"], True)
    assert (nieuw["status"], nieuw["herhaal"], nieuw["herhaald_van"]) == ("gepland", True, OUD["id"])
    assert not {"announce_message_id", "discord_event_id", "live_stand"} & nieuw.keys()
    assert repo.bijgewerkt == [(OUD["id"], {"herhaal": False})]
    assert len(repo.regels) == 1


def test_stond_het_er_al_dan_komt_er_geen_tweede():
    repo = Repo(bestaat_al=True)
    _ronde(repo)
    assert repo.bijgewerkt == [(OUD["id"], {"herhaal": False})]
    assert not repo.regels


def test_andere_databasefout_laat_de_reeks_doorlopen():
    repo = Repo()

    async def stuk(_velden):
        raise APIError({"code": "57014", "message": "timeout"})

    repo.maak_event = stuk
    with pytest.raises(APIError):
        _ronde(repo)
    assert not repo.bijgewerkt  # volgende ronde opnieuw
