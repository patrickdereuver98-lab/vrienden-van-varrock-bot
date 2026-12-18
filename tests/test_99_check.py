"""Tests voor de snelle 99/max-check tussen de dagelijkse syncs door."""

import asyncio

from src.services.osrs import SKILLS
from src.services.progression_engine import XP_99, skills_dicht_bij_99
from src.services.sync_service import check_99s, sync_levels
from src.services.wom_client import WomLevel


def test_skills_dicht_bij_99_alleen_binnen_marge():
    xp = {
        "a1": {"mining": XP_99 - 100_000, "attack": XP_99 - 2_000_000, "magic": XP_99},
        "a2": {"strength": XP_99 - 499_999, "fishing": XP_99 + 5_000_000},
    }
    assert skills_dicht_bij_99(xp, marge=500_000) == [s for s in SKILLS if s in {"mining", "strength"}]
    assert skills_dicht_bij_99({}) == []


class NepWom:
    def __init__(self, levels): self.levels, self.gevraagd = levels, []
    async def groep_levels(self, group_id, skill):
        self.gevraagd.append(skill)
        return self.levels.get(skill, [])


class NepRepo:
    def __init__(self, leden, levels, xp):
        self.leden, self.levels, self.xp = leden, levels, xp
        self.opgeslagen, self.claims, self.acc_updates = [], [], {}
    async def alle_leden(self): return self.leden
    async def skill_levels(self): return self.levels
    async def skill_ervaring(self): return self.xp
    async def gelogde_sleutels(self, prefix): return set()
    async def claim_melding(self, soort, sleutel, **kw): self.claims.append(sleutel); return True
    async def werk_account_bij(self, acc_id, velden): self.acc_updates[acc_id] = velden
    async def sla_levels_op(self, rijen): self.opgeslagen.extend(rijen)


def _lid(i, baseline=True, status="actief"):
    return {"id": f"m{i}", "status": status, "discord_id": None, "member_accounts": [
        {"id": f"a{i}", "member_id": f"m{i}", "rsn": f"Speler{i}", "rsn_normalized": f"speler{i}",
         "wom_player_id": i, "is_primary": True, "baseline_done": baseline}]}


def test_snelle_check_haalt_alleen_bijna_99_op_en_meldt_max():
    # a1 heeft alles 99 behalve mining (98, bijna 99); a2 zit nergens dichtbij.
    a1 = {s: 99 for s in SKILLS} | {"mining": 98}
    leden = [_lid(1), _lid(2)]
    repo = NepRepo(leden, {"a1": a1, "a2": {s: 50 for s in SKILLS}},
                   {"a1": {"mining": XP_99 - 10_000}, "a2": {"mining": 100_000}})
    wom = NepWom({"mining": [WomLevel(1, "Speler1", 99, XP_99 + 1), WomLevel(2, "Speler2", 50, 100_000)]})
    skills, res = asyncio.run(check_99s(repo, wom, 1))
    assert skills == ["mining"] and wom.gevraagd == ["mining"]
    soorten = sorted(nm.mijlpaal.soort for nm in res.nieuwe_mijlpalen)
    assert soorten == ["level_99", "max"]  # max telt met de opgeslagen levels van de andere skills
    assert {r["skill"] for r in repo.opgeslagen} == {"mining"}


def test_snelle_check_slaat_accounts_zonder_baseline_over():
    repo = NepRepo([_lid(1, baseline=False)], {}, {"a1": {"mining": XP_99 - 10}})
    wom = NepWom({"mining": [WomLevel(1, "Speler1", 99, XP_99)]})
    _, res = asyncio.run(check_99s(repo, wom, 1))
    assert res.nieuwe_mijlpalen == [] and res.baseline_vastgelegd == 0 and repo.acc_updates == {}


def test_niets_dichtbij_betekent_geen_wom_calls():
    repo = NepRepo([_lid(1)], {}, {"a1": {"mining": 100}})
    wom = NepWom({})
    skills, res = asyncio.run(check_99s(repo, wom, 1))
    assert skills == [] and wom.gevraagd == [] and res.accounts_bijgewerkt == 0


def test_volledige_sync_vraagt_alle_skills():
    wom = NepWom({})
    asyncio.run(sync_levels(NepRepo([_lid(1)], {}, {}), wom, 1))
    assert wom.gevraagd == list(SKILLS)
