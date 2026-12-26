"""Tests voor de levelcheck (elk uur en bij de dagelijkse sync)."""

import asyncio

from src.services.osrs import SKILLS
from src.services.sync_service import sync_levels
from src.services.wom_client import WomLevel


class NepWom:
    def __init__(self, levels): self.levels, self.gevraagd = levels, []
    async def groep_levels(self, group_id, skill):
        self.gevraagd.append(skill)
        return self.levels.get(skill, [])


class NepRepo:
    def __init__(self, leden, levels):
        self.leden, self.levels = leden, levels
        self.opgeslagen, self.claims, self.acc_updates = [], [], {}
    async def alle_leden(self): return self.leden
    async def skill_levels(self): return self.levels
    async def gelogde_sleutels(self, prefix): return set()
    async def claim_melding(self, soort, sleutel, **kw): self.claims.append(sleutel); return True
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
