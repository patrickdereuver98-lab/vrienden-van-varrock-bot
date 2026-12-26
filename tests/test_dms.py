"""Persoonlijke DM's: wie krijgt er een, precies één keer, en nooit over iets van vroeger."""

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import discord
import pytest

from src.cogs import dms as dms_cog
from src.cogs.dms import MAX_PER_RONDE, OMSCHRIJVING, Dms
from src.services.dm_engine import Dm, DmLid, RankWijziging, Winst, rank_dms, schrijf_dm, winst_dms
from src.services.dm_service import DM_VANAF
from src.services.instellingen import Instellingen
from src.services.rank_engine import RankTier
from src.services.teksten import PER_KEY

NU = datetime(2026, 12, 22, 12, 0, tzinfo=timezone.utc)
UUR = timedelta(hours=1)
TIERS = [RankTier("Sentry", 40, 180, True, False), RankTier("Warden", 60, 365, True, False),
         RankTier("Gamer", 120, None, False, True)]


def lid(rank="Warden", **kw):
    return DmLid(**({"member_id": "m1", "discord_id": "11", "rsn": "Jan", "rank": rank} | kw))


def winst(**kw):
    return Winst(**({"event_id": "e1", "event_type": "BOTW", "titel": "Zulrah-week", "lid": lid(), "rsn": "Jan",
                     "positie": 1, "score": 1234, "prijs": None, "op": NU - UUR} | kw))


def wijziging(naar="Warden", van="Sentry", **kw):
    return RankWijziging(**({"id": 7, "lid": lid(naar), "van": van, "naar": naar, "op": NU - UUR} | kw))


# ---------------------------------------------------------------- engine
def test_rankup_en_handmatig_zetten_geven_samen_een_dm():
    dms = rank_dms([wijziging(), wijziging(id=8, door_staff=True)], [], TIERS, NU)
    assert [(d.sleutel, d.tekst_key) for d in dms] == [("dm:rank:m1:Warden", "dm_rankup")]


@pytest.mark.parametrize("w", [
    wijziging(lid=lid("Sentry")),                                  # intussen teruggezet
    wijziging(naar="Sentry", van="Warden", door_staff=True),       # omlaag
    wijziging(op=NU - timedelta(seconds=30)),                      # nog in de bedenktijd
    wijziging(lid=lid(discord_id=None)),
    wijziging(lid=lid(status="verlaten")),
    wijziging(naar="Bestaat niet"),
])
def test_geen_rank_dm(w):
    assert rank_dms([w], [], TIERS, NU) == []


def test_speciale_rank_na_eventwinst_noemt_het_event():
    w = wijziging(naar="Gamer", van="Warden", door_staff=True)
    [dm] = rank_dms([w], [winst(op=NU - 2 * UUR)], TIERS, NU)
    assert dm.tekst_key == "dm_winst_rank" and dm.waarden["event"] == "Zulrah-week"
    for andere in (winst(op=NU - timedelta(days=40)), winst(positie=2, op=NU - 2 * UUR), winst(op=NU),
                   winst(lid=lid(member_id="m2"), op=NU - 2 * UUR)):
        assert rank_dms([w], [andere], TIERS, NU)[0].tekst_key == "dm_rankup"


def test_winst_dm_voor_plek_1_en_prijswinnaars_een_per_lid():
    dms = winst_dms([winst(positie=3, rsn="Alt", prijs="2M gp"), winst(), winst(lid=lid(member_id="m2"), positie=2),
                     winst(lid=lid(member_id="m3"), positie=2, prijs="5M gp")])
    assert {d.lid.member_id: d.waarden["plek"] for d in dms} == {"m1": 1, "m3": 2}
    assert dms[0].waarden["score"] == "1.234 kc"
    assert winst_dms([winst(event_type="DROP", score=1)])[0].waarden["score"] == "1 item"
    assert winst_dms([winst(event_type="LOS", metric="zulrah", score=5)])[0].waarden["score"] == "5 kc"


def test_tekst_kiest_een_versie_en_laat_prijsregel_weg_zonder_prijs():
    zonder, met = winst_dms([winst()])[0], winst_dms([winst(prijs="10M gp")])[0]
    assert "🎁" not in schrijf_dm(zonder, {}) and "10M gp" in schrijf_dm(met, {})
    dm = Dm("s", lid(), "dm_rankup", {"rsn": "Jan", "naar": "Warden"})
    assert schrijf_dm(dm, {"dm_rankup": "A {rsn}\n---\nB {rsn}"}) in ("A Jan", "B Jan")
    for key in OMSCHRIJVING:
        waarden = {p: "x" for p in PER_KEY[key].placeholders}
        for i in range(12):  # alle versies
            tekst = schrijf_dm(Dm(str(i), lid(), key, waarden), {})
            assert tekst and "---" not in tekst and "{" not in tekst


# ---------------------------------------------------------------- cog
class NepRepo:
    def __init__(self, rankups=(), staff=(), winnaars=()):
        self.inst: dict = {DM_VANAF: {"op": (NU - timedelta(days=1)).isoformat(), "test": False}}
        self.rankups, self.staff, self.winnaars = list(rankups), list(staff), list(winnaars)
        self.sleutels: set[str] = set()
        self.logs: list[str] = []

    async def instelling(self, key):
        return self.inst.get(key)

    async def zet_instelling(self, key, waarde):
        self.inst[key] = waarde

    async def gemelde_rankups(self, sinds):
        return [r for r in self.rankups if datetime.fromisoformat(r["created_at"]) > sinds]

    async def staff_rankwijzigingen(self, sinds):
        return self.staff

    async def winnaars_sinds(self, sinds):
        return self.winnaars

    async def leden_op_rsns(self, rsns):
        return {r: {"id": f"id-{r}", **LID} for r in rsns}

    async def rank_tiers(self):
        return TIERS

    async def bestaande_sleutels(self, sleutels):
        return self.sleutels & set(sleutels)

    async def claim_melding(self, soort, sleutel, **kw):
        nieuw = sleutel not in self.sleutels
        self.sleutels.add(sleutel)
        return nieuw

    async def geef_claim_vrij(self, sleutel):
        self.sleutels.discard(sleutel)

    async def bevestig_melding(self, *a):
        pass

    async def log(self, tekst, *a, **kw):
        self.logs.append(tekst)


LID = {"discord_id": "11", "discord_name": "jan", "status": "actief", "current_rank": "Warden",
       "member_accounts": [{"rsn": "Alt", "is_primary": False}, {"rsn": "Jan", "is_primary": True}]}


def rankup(i=1, op=NU - UUR, sleutel="rank_up"):
    return {"id": i, "dedupe_key": f"{sleutel}:{i}", "payload": {"van": "Sentry", "naar": "Warden", "dagen": 365},
            "member_id": f"m{i}", "created_at": op.isoformat(), "members": LID}


def maak_cog(repo, monkeypatch, fout=None):
    monkeypatch.setattr(dms_cog, "PAUZE", 0)
    gestuurd: list[tuple[str, str]] = []
    bericht = SimpleNamespace(id=1, channel=SimpleNamespace(id=2))

    async def fetch_user(uid):
        async def send(tekst):
            if fout:
                raise fout
            gestuurd.append(("dm", tekst))
            return bericht
        return SimpleNamespace(send=send)

    async def stuur(soort, tekst, instellingen=None):
        gestuurd.append(("kanaal", tekst))
        return bericht

    async def teksten():
        return {}

    cog = Dms.__new__(Dms)  # zonder de ronde te starten
    cog._pauze_tot = None
    cog.bot = SimpleNamespace(repo=repo, fetch_user=fetch_user, stuur=stuur, teksten=teksten)
    return cog, gestuurd


def draai(cog, **kw):
    return asyncio.run(cog.verwerk(Instellingen(**({"test_mode": False} | kw)), NU))


def test_dm_gaat_een_keer(monkeypatch):
    repo = NepRepo([rankup()], winnaars=[{
        "event_id": "e1", "positie": 1, "rsn": "Jan", "rsn_normalized": "jan", "gained": 5, "prijs": "1M",
        "created_at": (NU - UUR).isoformat(), "events": {"type": "DROP", "title": "Barrows"}}])
    cog, gestuurd = maak_cog(repo, monkeypatch)
    assert draai(cog) == 2 and draai(cog) == 0
    assert [s for s, _ in gestuurd] == ["dm", "dm"]
    assert any("Barrows" in t for _, t in gestuurd) and any("Warden" in t and "Jan" in t for _, t in gestuurd)


def test_eerste_ronde_en_uitzetten_geven_geen_inhaalgolf(monkeypatch):
    repo = NepRepo([rankup()])
    repo.inst = {}
    cog, gestuurd = maak_cog(repo, monkeypatch)
    assert draai(cog) == 0 and draai(cog) == 0
    assert repo.inst[DM_VANAF] == {"op": NU.isoformat(), "test": False}
    draai(cog, features={"dms": False})
    assert not repo.inst[DM_VANAF] and gestuurd == []


def test_hooguit_vijf_per_ronde(monkeypatch):
    cog, gestuurd = maak_cog(NepRepo([rankup(i) for i in range(8)]), monkeypatch)
    assert draai(cog) == MAX_PER_RONDE and draai(cog) == 3 and len(gestuurd) == 8


def test_stil_en_testrankups_geven_geen_dm(monkeypatch):
    repo = NepRepo([rankup(sleutel="test:rank_up")], staff=[{
        "id": 9, "member_id": "m9", "from_rank": "Sentry", "to_rank": "Warden",
        "changed_at": (NU - UUR).isoformat(), "members": LID}])
    repo.sleutels.add("dm:stil:9")
    cog, _ = maak_cog(repo, monkeypatch)
    assert draai(cog) == 0
    repo.sleutels.clear()
    assert draai(cog) == 1


def test_rankup_dm_noemt_de_dagen_en_wacht_niet_op_afvinken(monkeypatch):
    cog, gestuurd = maak_cog(NepRepo([rankup()]), monkeypatch)
    assert draai(cog) == 1
    assert "365" in gestuurd[0][1] and "in-game" in gestuurd[0][1]


def test_dagen_bij_handmatige_rank_en_zonder_join_datum(monkeypatch):
    for joined, verwacht in (("2025-12-22", "365"), (None, None)):
        repo = NepRepo(staff=[{"id": 9, "member_id": "m9", "from_rank": "Sentry", "to_rank": "Warden",
                               "changed_at": (NU - UUR).isoformat(), "members": {**LID, "joined_clan_at": joined}}])
        cog, gestuurd = maak_cog(repo, monkeypatch)
        assert draai(cog) == 1
        assert "{" not in gestuurd[0][1] and (verwacht in gestuurd[0][1] if verwacht else "dagen" not in gestuurd[0][1])


def test_vergissing_herstellen_geeft_geen_dm():
    fout = wijziging(naar="Sentry", van="Warden", door_staff=True, lid=lid(), op=NU - 2 * UUR)
    assert rank_dms([fout, wijziging(id=8, door_staff=True)], [], TIERS, NU) == []


def test_testmodus_stuurt_alleen_naar_het_testkanaal(monkeypatch):
    repo = NepRepo([rankup()])
    repo.inst[DM_VANAF]["test"] = True
    cog, gestuurd = maak_cog(repo, monkeypatch)
    assert draai(cog, test_mode=True) == 0  # geen testkanaal ingesteld
    draai(cog, test_mode=True, kanalen={"test": 5, "ranks": 6})
    assert [s for s, _ in gestuurd] == ["kanaal"]
    # Testmodus uit: wat tijdens het testen gebeurde, geeft geen DM's aan echte leden.
    assert draai(cog) == 0 and draai(cog) == 0 and len(gestuurd) == 1


def _fout(soort, status, code):
    return soort(SimpleNamespace(status=status, reason="x"), {"code": code, "message": "x"})


def test_dms_dicht_of_afgekeurd_niet_opnieuw(monkeypatch):
    for fout in (_fout(discord.Forbidden, 403, 50007), _fout(discord.HTTPException, 400, 50035)):
        repo = NepRepo([rankup(1), rankup(2)])
        cog, _ = maak_cog(repo, monkeypatch, fout)
        assert draai(cog) == 0 and len(repo.logs) == 2
        assert repo.sleutels == {"dm:rank:m1:Warden", "dm:rank:m2:Warden"} and cog._pauze_tot is None


def test_te_veel_dms_of_storing_pauzeert_en_probeert_later_opnieuw(monkeypatch):
    for fout in (_fout(discord.Forbidden, 403, 40003), _fout(discord.HTTPException, 500, 0)):
        repo = NepRepo([rankup(1), rankup(2)])
        cog, _ = maak_cog(repo, monkeypatch, fout)
        assert draai(cog) == 0 and repo.sleutels == set() and cog._pauze_tot > NU


def test_eigen_tekst_die_leeg_uitvalt_wordt_de_standaard():
    assert "Jan" in schrijf_dm(winst_dms([winst()])[0], {"dm_winst": "Je prijs: {prijs}"})
