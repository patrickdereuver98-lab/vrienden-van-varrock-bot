"""Clanpot: bedragen lezen en beslissen wat vanzelf telt."""

import json

import pytest

from src.services.clanpot_engine import (
    GENEGEERD,
    GETELD,
    TWIJFEL,
    Lezing,
    beslis,
    gp,
    lees_antwoord,
    lees_bedrag,
)


@pytest.mark.parametrize("tekst, verwacht", [
    ("20M", 20_000_000), ("5,000K", 5_000_000), ("2.5m", 2_500_000), ("2,5 M", 2_500_000),
    ("1.000.000 gp", 1_000_000), ("1,000,000 coins", 1_000_000), (750_000, 750_000), ("1b", 1_000_000_000),
    ("0.125b", 125_000_000), ("0,500m", 500_000),
    ("", None), ("veel", None), ("-5m", None), ("1.00.0", None), (0, None), (True, None),
])
def test_bedrag_lezen(tekst, verwacht):
    assert lees_bedrag(tekst) == verwacht


def test_bedrag_tonen():
    assert [gp(n) for n in (125_000_000, 2_500_000, 750_000, 1_234_567, -20_000_000, 0)] == [
        "125M", "2,5M", "750K", "1.234.567 gp", "-20M", "0 gp"]


def test_alleen_een_duidelijke_donatie_telt_vanzelf():
    goed = Lezing("donatie", 5_000_000, "Zezima", 0.95)
    assert beslis(goed).status == GETELD and beslis(goed).bedrag == 5_000_000
    assert beslis(goed, recent=[5_000_000]).status == TWIJFEL
    assert beslis(Lezing("donatie", 5_000_000, "", 0.5)).status == TWIJFEL
    assert beslis(Lezing("donatie", 900_000_000, "", 0.99)).status == TWIJFEL
    assert beslis(Lezing("donatie", None, "", 0.99)).status == TWIJFEL
    assert beslis(Lezing("uitkering", 5_000_000, "", 0.99)).status == TWIJFEL
    assert beslis(Lezing("saldo", 5_000_000, "", 0.99)).status == TWIJFEL
    assert beslis(Lezing("niets", None, "", 0.99)).status == GENEGEERD
    assert beslis(None).status == TWIJFEL


def test_antwoord_van_gemini():
    lezing = lees_antwoord(json.dumps({"soort": "donatie", "bedrag": "10M", "van": "Zezima", "zekerheid": 0.9}))
    assert lezing == Lezing("donatie", 10_000_000, "Zezima", 0.9)
    assert lees_antwoord("geen json") is None
    assert lees_antwoord('{"soort": "iets"}') is None
