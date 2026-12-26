"""Rank-ups: één bericht per dag in #ranks, aangevuld als er later die dag meer bijkomen."""

import asyncio
from datetime import date
from types import SimpleNamespace

from src.cogs.progression import RANKUP_DAGBERICHT, Progressie
from src.services.instellingen import Instellingen
from src.services.rank_engine import (
    RankActie,
    RankBesluit,
    rankup_dag_regels,
    rankup_dag_tekst,
    rankup_dag_titel,
)
from src.services.sync_service import RankKandidaat

VANDAAG = date(2026, 12, 18)


def test_dagregels_vullen_aan_op_dezelfde_dag():
    opgeslagen = {"datum": "2026-12-18", "kanaal": "5", "bericht": "77", "regels": ["Jan"]}
    assert rankup_dag_regels(opgeslagen, VANDAAG, 5, ["Piet"]) == (["Jan", "Piet"], "77")


def test_nieuwe_dag_of_ander_kanaal_geeft_nieuw_bericht():
    opgeslagen = {"datum": "2026-12-17", "kanaal": "5", "bericht": "77", "regels": ["Jan"]}
    assert rankup_dag_regels(opgeslagen, VANDAAG, 5, ["Piet"]) == (["Piet"], None)
    opgeslagen["datum"] = "2026-12-18"
    assert rankup_dag_regels(opgeslagen, VANDAAG, 6, ["Piet"]) == (["Piet"], None)
    assert rankup_dag_regels(None, VANDAAG, 5, ["Piet"]) == (["Piet"], None)


def test_dagtekst_en_titel():
    assert rankup_dag_titel(VANDAAG, 1) == "⬆️ 1 rank-up op 18 december"
    assert rankup_dag_titel(VANDAAG, 3) == "⬆️ 3 rank-ups op 18 december"
    lang = rankup_dag_tekst([f"regel {i} " + "x" * 90 for i in range(100)])
    assert len(lang) <= 4000 and lang.endswith("(zie het dashboard bij Ranks)")


class NepBericht:
    def __init__(self, id_):
        self.id, self.channel = id_, SimpleNamespace(id=5)


class NepRepo:
    def __init__(self):
        self.instellingen: dict = {}
        self.claims: list[str] = []
        self.bevestigd: list[tuple[str, int]] = []
        self.leden: dict = {}

    async def claim_melding(self, soort, sleutel, **kw):
        if sleutel in self.claims:
            return False
        self.claims.append(sleutel)
        return True

    async def bevestig_melding(self, sleutel, kanaal, bericht):
        self.bevestigd.append((sleutel, bericht))

    async def geef_claim_vrij(self, sleutel):
        self.claims.remove(sleutel)

    async def instelling(self, key):
        return self.instellingen.get(key)

    async def zet_instelling(self, key, waarde):
        self.instellingen[key] = waarde

    async def lid(self, member_id):
        return None

    async def werk_lid_bij(self, member_id, velden):
        self.leden[member_id] = velden

    async def log_rank_wijziging(self, *a):
        pass


def _kandidaat(i):
    b = RankBesluit(f"m{i}", RankActie.PROMOVEREN, "Recruit", "Guardian", 30, "30 dagen")
    return RankKandidaat(b, {"discord_id": None}, f"Speler{i}")


def test_rankups_in_een_bericht_per_dag():
    repo = NepRepo()
    gestuurd = []

    async def stuur(soort, inhoud=None, embed=None, instellingen=None):
        gestuurd.append(embed)
        return NepBericht(100 + len(gestuurd))

    cog = Progressie.__new__(Progressie)  # zonder de planner te starten
    cog.bot = SimpleNamespace(repo=repo, stuur=stuur)
    inst = Instellingen(test_mode=False)
    inst.kanalen["ranks"] = 5

    n = asyncio.run(cog._meld_promoties([_kandidaat(1), _kandidaat(2), _kandidaat(3)], {}, inst, {}, VANDAAG))
    assert n == 3 and len(gestuurd) == 1  # drie rank-ups, één bericht
    assert gestuurd[0].title == "⬆️ 3 rank-ups op 18 december"
    assert "Speler2" in gestuurd[0].description
    blokjes = gestuurd[0].description.split("\n\n")
    assert [b.splitlines()[:2] for b in blokjes] == [[f"**Speler{i}**", "Recruit → **Guardian**"] for i in (1, 2, 3)]
    assert len({b.splitlines()[2] for b in blokjes}) == 3  # niet twee keer dezelfde grap
    assert {b for _, b in repo.bevestigd} == {101}
    assert repo.instellingen[RANKUP_DAGBERICHT]["regels"][0].startswith("**Speler1**")
    assert repo.leden["m1"]["current_rank"] == "Guardian"

    # Dezelfde rank-ups nog eens: al gemeld, dus geen bericht.
    assert asyncio.run(cog._meld_promoties([_kandidaat(1)], {}, inst, {}, VANDAAG)) == 0
    assert len(gestuurd) == 1
