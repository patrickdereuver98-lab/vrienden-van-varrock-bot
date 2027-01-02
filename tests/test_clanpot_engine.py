"""Clanpot: bedragen lezen en beslissen wat vanzelf telt."""

import json
from datetime import datetime, timedelta, timezone

import pytest

from src.services.clanpot_engine import (
    GENEGEERD,
    GETELD,
    TWIJFEL,
    Lezing,
    beslis,
    beslis_coffer,
    gp,
    lees_antwoord,
    lees_bedrag,
    lees_coffer,
    tegenhangers,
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


@pytest.mark.parametrize("regel, verwacht", [
    ("Jan Jansen has deposited 1,000,000 coins into the coffer.", ("Jan Jansen", 1_000_000, "")),
    ("<:icoon:123> **[Vrienden VV]** Jan has deposited 5,000,000 coins into the coffer.", ("Jan", 5_000_000, "")),
    ("**Vrienden VV**: Jan has deposited one coin into the coffer.", ("Jan", 1, "Vrienden VV")),
    ("<int_0=2500000>Jan has deposited <int_0:spacer> coins into the coffer.", ("Jan", 2_500_000, "")),
    ("Piet: Jan has deposited 5,000,000 coins into the coffer.", ("Jan", 5_000_000, "Piet")),
    ("Jan has withdrawn 5,000,000 coins into the coffer.", None),
    ("lol Jan has deposited 5m into the coffer", None),
    ("\u200bJan has  deposited 100,000 coins into the coffer\\.\u200b", ("Jan", 100_000, "")),
    ("*Jan has deposited 100,000 coins into the coffer.*", ("Jan", 100_000, "")),
])
def test_cofferregel_lezen(regel, verwacht):
    r = lees_coffer(regel)
    assert (r and (r.naam, r.bedrag, r.spreker)) == verwacht


@pytest.mark.parametrize("bedrag, lid, getypt, elders, status", [
    (5_000_000, True, False, False, GETELD),
    (5_000_000, True, True, False, TWIJFEL),
    (5_000_000, False, False, False, TWIJFEL),
    (60_000_000, True, False, False, TWIJFEL),
    (5_000_000, True, False, True, TWIJFEL),
])
def test_coffer_telt_alleen_als_het_zeker_is(bedrag, lid, getypt, elders, status):
    besluit = beslis_coffer(bedrag, naam_is_lid=lid, spreker_is_lid=getypt, elders=elders)
    assert (besluit.status, besluit.bedrag) == (status, bedrag if status == GETELD else 0)


def test_coffer_na_eigen_screenshot_telt_niet_nog_eens():
    besluit = beslis_coffer(100_000, naam_is_lid=True, spreker_is_lid=False, elders=True, al_geteld=True)
    assert (besluit.status, besluit.bedrag) == (GENEGEERD, 0)


def test_opname_uit_de_coffer_lezen():
    r = lees_coffer("Jan has withdrawn 5,000,000 coins from the coffer.")
    assert (r.naam, r.bedrag, r.opname) == ("Jan", 5_000_000, True)


def _rij(id_, hash_, minuten=0, status=GETELD, wie="jan", ai=None):
    return {"id": id_, "hash": hash_, "status": status, "wie": wie, "ai": ai,
            "created_at": (TOEN + timedelta(minutes=minuten)).isoformat()}


TOEN = datetime(2027, 1, 2, 11, 0, tzinfo=timezone.utc)


def _zoek(rijen, spel=False):
    return tegenhangers(rijen, spel=spel, naam="jan", toen=TOEN, sleutel=str.lower)


def test_een_coffer_melding_streept_hooguit_een_screenshot_weg():
    melding = _rij("a", "spel:jan:5")
    assert _zoek([melding]) == ("a", False)
    kopie = _rij("b", "abc", status=GENEGEERD, ai={"dubbel_van": "a"})
    assert _zoek([melding, kopie]) == (None, False)  # tweede storting telt gewoon


def test_twijfel_over_dezelfde_storting_gaat_naar_staff():
    assert _zoek([_rij("a", "spel:jan:5", status=TWIJFEL)]) == (None, True)
    assert _zoek([_rij("a", "spel:piet:5", wie="piet")]) == (None, True)
    assert _zoek([_rij("a", "spel:jan:5", minuten=-600)]) == (None, True)
    assert _zoek([_rij("a", "abc")], spel=True) == ("a", False)


def test_met_een_lid_erbij_hoeft_het_lezen_minder_zeker():
    lezing = Lezing("donatie", 5_000_000, "jan", 0.6)
    assert (beslis(lezing).status, beslis(lezing, lid=True).status) == (TWIJFEL, GETELD)
