"""AI-budget: grens per dag (Pacific-tijd, zoals Google telt) en per minuut."""

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from src.services.ai_budget import AiBudget, google_dag
from src.services.gemini_writer import GeminiWriter
from src.services.instellingen import uit_rijen

T0 = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)  # 04:00 in Californië


def test_google_dag_is_pacific():
    assert google_dag(T0) == "2026-12-18"
    assert google_dag(datetime(2026, 12, 18, 7, 59, tzinfo=timezone.utc)) == "2026-12-17"


def test_dagbudget_en_nieuwe_dag():
    b = AiBudget(per_dag=2, per_minuut=0)
    assert b.neem(T0) and b.neem(T0 + timedelta(minutes=1))
    assert not b.neem(T0 + timedelta(minutes=2)) and b.dag_op(T0) and b.rest(T0) == 0
    morgen = T0 + timedelta(days=1)
    assert b.rest(morgen) == 2 and b.neem(morgen)


def test_minuutgrens_en_wachttijd():
    b = AiBudget(per_dag=0, per_minuut=2)
    assert b.neem(T0) and b.neem(T0 + timedelta(seconds=10))
    assert not b.neem(T0 + timedelta(seconds=20))
    assert b.wachttijd(T0 + timedelta(seconds=20)) == 40
    assert b.neem(T0 + timedelta(seconds=60))
    assert b.rest(T0) is None  # geen daggrens


def test_stand_en_herstel():
    b = AiBudget(per_dag=10)
    b.neem(T0)
    b.neem(T0)
    assert b.gewijzigd and b.stand() == {"dag": "2026-12-18", "aantal": 2, "max": 10}
    nieuw = AiBudget(per_dag=10)
    nieuw.herstel(b.stand(), T0)
    assert nieuw.rest(T0) == 8
    oud = AiBudget(per_dag=10)
    oud.herstel({"dag": "2026-12-01", "aantal": 9}, T0)
    oud.herstel("rommel", T0)
    assert oud.rest(T0) == 10


def test_instellingen_lezen_limieten_en_nul():
    i = uit_rijen({"ai_max_per_dag": 0, "ai_max_per_minuut": "3", "bingo_max_per_dag": -1,
                   "ai_gebruik": {"dag": "2026-12-18", "aantal": 4}})
    assert (i.ai_max_per_dag, i.ai_max_per_minuut, i.bingo_max_per_dag) == (0, 3, 30)
    assert i.ai_gebruik["aantal"] == 4
    standaard = uit_rijen({})
    assert (standaard.ai_max_per_dag, standaard.ai_max_per_minuut, standaard.bingo_max_per_dag) == (18, 4, 30)


class _NepModels:
    def __init__(self):
        self.aanroepen = 0

    async def generate_content(self, **_):
        self.aanroepen += 1
        return SimpleNamespace(text="Gz met je 99!")


def test_writer_valt_terug_als_het_dagbudget_op_is():
    models = _NepModels()
    client = SimpleNamespace(aio=SimpleNamespace(models=models))
    w = GeminiWriter(None, client=client, budget=AiBudget(per_dag=1, per_minuut=0), klok=lambda: T0)

    async def run():
        eerste = await w.schrijf("99", {"wie": "Jan", "skill": "Attack", "aantal_99s": 1}, "vast")
        tweede = await w.schrijf("99", {"wie": "Jan", "skill": "Attack", "aantal_99s": 1}, "vast")
        beeld = await w.lees_afbeelding("bingo", b"x", "image/png", "{}")
        return eerste, tweede, beeld

    eerste, tweede, beeld = asyncio.run(run())
    assert (eerste, tweede, beeld) == ("Gz met je 99!", "vast", None)
    assert models.aanroepen == 1
