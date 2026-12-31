"""Tests voor de levelcheck (elk uur en bij de dagelijkse sync)."""

import asyncio
from datetime import datetime, timedelta, timezone

import pytest

from src.services.osrs import SKILLS
from src.services.progression_engine import liep_achter
from src.services.sync_service import sync_levels, verwerk_standen
from src.services.wom_client import WomFout, WomLevel, WomStand

NU = datetime(2026, 12, 26, tzinfo=timezone.utc)


class NepWom:
    def __init__(self, levels, snapshots=()):
        self.levels, self.gevraagd, self.standen = levels, [], snapshots
    async def snapshots(self, username, start, eind):
        if isinstance(self.standen, Exception):
            raise self.standen
        return list(self.standen)
    async def groep_levels(self, group_id, skill):
        self.gevraagd.append(skill)
        return self.levels.get(skill, [])


class NepRepo:
    def __init__(self, leden, levels):
        self.leden, self.levels, self.xp = leden, levels, {}
        self.opgeslagen, self.claims, self.acc_updates = [], [], {}
    async def alle_leden(self): return self.leden
    async def skill_levels(self, account_ids=None):
        return {a: {s: (lvl, self.xp.get(s, 0)) for s, lvl in per.items()}
                for a, per in self.levels.items() if account_ids is None or a in account_ids}
    async def accounts_op_wom_ids(self, ids):
        return [acc | {"members": lid} for lid in self.leden for acc in lid["member_accounts"]
                if acc["wom_player_id"] in ids]
    async def gelogde_sleutels(self, prefix): return set()
    async def claim_melding(self, soort, sleutel, **kw):
        self.claims.append(sleutel)
        return True
    async def werk_account_bij(self, acc_id, velden): self.acc_updates[acc_id] = velden
    async def sla_levels_op(self, rijen): self.opgeslagen.extend(rijen)


def _lid(i, baseline=True, status="actief"):
    return {"id": f"m{i}", "status": status, "discord_id": None, "member_accounts": [
        {"id": f"a{i}", "member_id": f"m{i}", "rsn": f"Speler{i}", "rsn_normalized": f"speler{i}",
         "wom_player_id": i, "is_primary": True, "baseline_done": baseline}]}


def test_grote_sprong_naar_99_wordt_gezien_en_alle_skills_gevraagd():
    # Vorige keer ver van 99: toch moet de eerstvolgende check de nieuwe 99 vinden.
    repo = NepRepo([_lid(1)], {"a1": {"herblore": 97}})
    wom = NepWom({"herblore": [WomLevel(1, "Speler1", 99, 13_034_431)]})
    res = asyncio.run(sync_levels(repo, wom, 1))
    assert wom.gevraagd == list(SKILLS)
    assert [(nm.mijlpaal.soort, nm.mijlpaal.skill) for nm in res.nieuwe_mijlpalen] == [("level_99", "herblore")]


def test_account_zonder_baseline_geeft_geen_melding():
    repo = NepRepo([_lid(1, baseline=False)], {})
    wom = NepWom({"mining": [WomLevel(1, "Speler1", 99, 13_034_431)]})
    res = asyncio.run(sync_levels(repo, wom, 1))
    assert res.nieuwe_mijlpalen == [] and res.baseline_vastgelegd == 1
    assert repo.acc_updates == {"a1": {"baseline_done": True}}


def _stand(dagen_geleden, level):
    return (NU - timedelta(days=dagen_geleden), {"herblore": level})


@pytest.mark.parametrize("standen, oud", [
    ([_stand(2, 97), _stand(0, 99)], False),
    ([_stand(0, 99), _stand(8, 97)], True),     # volgorde van WOM maakt niet uit
    ([_stand(20, 97), _stand(3, 98), _stand(0, 99)], False),
    ([_stand(0, 99)], True),                    # niets eerder in het venster
    ([_stand(1, 97)], False),                   # 99 niet terug te vinden: gewoon melden
])
def test_liep_achter(standen, oud):
    assert liep_achter(standen, "herblore") is oud


@pytest.mark.parametrize("standen, gemeld", [
    ([_stand(30, 97), _stand(0, 99)], False),
    ([_stand(1, 97), _stand(0, 99)], True),
    (WomFout("weg"), True),
])
def test_oude_99_wordt_stil_vastgelegd(standen, gemeld):
    repo = NepRepo([_lid(1)], {"a1": {"herblore": 97}})
    wom = NepWom({"herblore": [WomLevel(1, "Speler1", 99, 13_034_431)]}, standen)
    res = asyncio.run(sync_levels(repo, wom, 1))
    assert bool(res.nieuwe_mijlpalen) is gemeld
    assert repo.claims == ([] if gemeld else ["99:a1:herblore"])


def test_bijgewerkte_speler_meldt_meteen_en_slaat_alleen_wijzigingen_op():
    repo = NepRepo([_lid(1)], {"a1": {"slayer": 98, "attack": 50}})
    repo.xp = {"slayer": 12_900_000, "attack": 101_333}
    stand = WomStand({"slayer": 99, "attack": 50, "overall": 500},
                     {"slayer": 13_034_500, "attack": 101_333, "overall": 1}, NU)
    res = asyncio.run(verwerk_standen(repo, NepWom({}), {1: stand}))
    assert [(nm.mijlpaal.skill, nm.rsn) for nm in res.nieuwe_mijlpalen] == [("slayer", "Speler1")]
    assert [(r["skill"], r["level"]) for r in repo.opgeslagen] == [("slayer", 99)]


def test_vertrokken_lid_wordt_niet_gemeld():
    repo = NepRepo([_lid(1, status="verlaten")], {})
    stand = WomStand({"slayer": 99}, {"slayer": 13_034_500}, NU)
    assert asyncio.run(verwerk_standen(repo, NepWom({}), {1: stand})).nieuwe_mijlpalen == []
    assert repo.opgeslagen == []
