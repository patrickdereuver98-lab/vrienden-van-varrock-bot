"""Ledenomgeving: wie op de toegangslijst komt, en dat de lijst niet ververst als de bot niets ziet."""

import asyncio
from types import SimpleNamespace

import pytest

from src.cogs.ledenlogin import Ledenlogin
from src.db.repository import Repository
from src.services.instellingen import Instellingen
from src.services.leden_toegang import ServerLid, mag_naar_binnen, toegestane_rollen
from src.services.rank_engine import RankTier

TIERS = [RankTier("Warden", 60, 365, True, False, "10"), RankTier("Owner", 200, None, False, True, "20"),
         RankTier("Nurse", 110, None, False, True, None), RankTier("Fout", 1, None, False, False, "30")]
ROLLEN = frozenset({10, 20})


def test_alleen_rank_rollen_zonder_de_landingsrollen():
    assert toegestane_rollen(TIERS, 30, None) == ROLLEN


@pytest.mark.parametrize("lid,mag", [
    (ServerLid("1", frozenset({10})), True),
    (ServerLid("1", frozenset({99})), False),                  # alleen Vrienden of niets
    (ServerLid("1", frozenset()), False),
    (ServerLid("1", frozenset({10}), is_bot=True), False),
    (ServerLid("1", frozenset({10}), pending=True), False),
    (ServerLid("2", frozenset({10})), False),                  # vertrokken volgens de clanlijst
])
def test_mag_naar_binnen(lid, mag):
    assert mag_naar_binnen(lid, ROLLEN, {"2"}) is mag


def _lid(i, rollen, guild_id=5):
    return SimpleNamespace(id=i, roles=[SimpleNamespace(id=r) for r in rollen], bot=False, pending=False,
                           guild=SimpleNamespace(id=guild_id))


class NepRepo:
    def __init__(self):
        self.lijst, self.stand, self.enkel = None, None, []

    async def instellingen(self):
        return Instellingen()

    async def rank_tiers(self):
        return TIERS

    async def vertrokken_discord_ids(self):
        return set()

    async def zet_leden_toegang(self, guild_id, mag):
        self.stand, self.lijst = guild_id, mag

    async def zet_lid_toegang(self, discord_id, mag):
        self.enkel.append((discord_id, mag))


def _cog(unavailable=False, verbonden=True):
    repo = NepRepo()

    async def fetch_members(limit):
        for lid in (_lid(1, [10]), _lid(2, [99])):
            yield lid

    guild = SimpleNamespace(id=5, unavailable=unavailable, fetch_members=fetch_members)
    cog = Ledenlogin.__new__(Ledenlogin)  # zonder de lus te starten
    cog.bot = SimpleNamespace(repo=repo, config=SimpleNamespace(discord_guild_id=5), get_guild=lambda _: guild)
    cog._slot, cog._verbonden = asyncio.Lock(), verbonden
    return cog, repo


def test_ronde_schrijft_de_lijst():
    cog, repo = _cog()
    assert asyncio.run(cog.werk_bij())
    assert (repo.stand, repo.lijst) == ("5", {"1"})


@pytest.mark.parametrize("kw", [{"unavailable": True}, {"verbonden": False}])
def test_ronde_ververst_niets_zonder_volledig_beeld(kw):
    cog, repo = _cog(**kw)
    assert not asyncio.run(cog.werk_bij())
    assert repo.lijst is None


def test_rol_weg_en_vertrek_trekken_meteen_in():
    cog, repo = _cog()

    async def doe():
        await cog.on_member_update(_lid(1, [10]), _lid(1, []))
        await cog.on_raw_member_remove(SimpleNamespace(guild_id=5, user=SimpleNamespace(id=2)))
        await cog.on_member_update(_lid(1, [10], 6), _lid(1, [], 6))  # andere server

    asyncio.run(doe())
    assert repo.enkel == [("1", False), ("2", False)]


class NepDb:
    """Net genoeg van supabase-py om de volgorde van `zet_leden_toegang` te zien."""

    def __init__(self, rijen):
        self.rijen, self.acties, self.not_ = rijen, [], self

    def table(self, naam):
        self.naam, self.actie = naam, "select"
        return self

    def select(self, *_):
        return self

    def is_(self, *_):
        return self

    order = eq = is_

    def range(self, *_):
        return self

    def delete(self):
        self.actie = "delete"
        return self

    def upsert(self, *_):
        self.actie = "upsert"
        return self

    def in_(self, _, ids):
        self.ids = ids
        return self

    async def execute(self):
        self.acties.append((self.actie, self.naam, self.ids if self.actie == "delete" else None))
        return SimpleNamespace(data=[{"discord_id": i} for i in self.rijen.get(self.naam, [])])


def test_intrekken_wist_ook_sessies_en_codes_voor_de_stand_ververst():
    repo = Repository.__new__(Repository)
    repo.db = NepDb({"leden_toegang": ["1", "2"], "leden_sessies": ["3"]})
    asyncio.run(repo.zet_leden_toegang("5", {"1"}))
    acties = repo.db.acties
    for tabel in ("leden_toegang", "leden_sessies", "leden_inlog"):
        assert ("delete", tabel, ["2", "3"]) in acties
    assert acties[-1][:2] == ("upsert", "leden_toegang_stand")
