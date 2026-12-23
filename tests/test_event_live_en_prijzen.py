"""Tests voor de live top 10, prijzen en losse events."""

from datetime import datetime, timedelta, timezone

from src.services.event_engine import (
    MAX_PRIJZEN,
    Deelnemer,
    StandRegel,
    bereken_stand,
    doel_tekst,
    eenheid,
    in_velden,
    live_kop,
    live_top,
    prijzen_tekst,
    prijzenlijst,
    schone_prijzen,
    stand_verversen,
)
from src.services.instellingen import uit_rijen

UTC = timezone.utc
NU = datetime(2026, 12, 18, 19, 0, tzinfo=UTC)  # vrijdag 20:00 in Amsterdam


# ------------------------------------------------------------------ live top 10
def test_live_top_is_dynamisch_en_maximaal_tien():
    assert live_top([]) == []
    twee = live_top([Deelnemer("Anna", 5), Deelnemer("Bob", 0), Deelnemer("Cas", 9)])
    assert [(r.positie, r.rsn) for r in twee] == [(1, "Cas"), (2, "Anna")]  # Bob zonder kc telt niet
    vijftien = live_top([Deelnemer(f"Lid{i}", i) for i in range(1, 16)])
    assert len(vijftien) == 10 and vijftien[0].rsn == "Lid15"


def test_live_kop_telt_mee():
    assert live_kop("BOTW", "Zulrah", 2, False) == "📊 Live top 2 · Zulrah"
    assert live_kop("BOTW", "Zulrah", 0, False) == "📊 Live stand · Zulrah"
    assert live_kop("SOTW", "WC", 10, True) == "🏆 Eindstand · WC"
    assert eenheid("BOTW") == "kc" and eenheid("SOTW") == "XP"
    assert eenheid("LOS", "zulrah") == "kc" and eenheid("LOS", "fishing") == "XP"


def test_stand_verversen_volgt_interval_met_ondergrens():
    assert stand_verversen(None, NU, 60)
    assert not stand_verversen(NU - timedelta(minutes=59), NU, 60)
    assert stand_verversen(NU - timedelta(minutes=60), NU, 60)
    assert stand_verversen(NU - timedelta(minutes=15), NU, 1)  # nooit vaker dan elk kwartier


# ------------------------------------------------------------------ prijzen
def test_prijzenlijst_met_gedeelde_plek():
    regels = [StandRegel(1, "A", 30), StandRegel(2, "B", 20), StandRegel(2, "C", 20), StandRegel(4, "D", 5)]
    lijst = prijzenlijst(regels, ["10M", "5M", "2M"])
    assert [(p.rsn, p.prijs) for p in lijst] == [("A", "10M"), ("B", "5M"), ("C", "5M")]
    assert "**A** krijgt 10M (30 kc)" in prijzen_tekst("BOTW", [], lijst)
    assert prijzen_tekst("BOTW", [], []) == "Niemand heeft een prijs gewonnen."
    assert prijzen_tekst("SOTW", ["10M", "", "1M"]) == "🥇 10M\n🥉 1M"


def test_schone_prijzen():
    assert schone_prijzen(None) == []
    assert schone_prijzen(["10M", " 5M ", "", None]) == ["10M", "5M"]
    assert uit_rijen({"event_prijzen": ["1M"]}).event_prijzen == []  # vaste prijzen bestaan niet meer


def test_doel_geeft_iedereen_die_het_haalt_de_prijs():
    regels = [StandRegel(1, "Anna", 2_000_000), StandRegel(2, "Bo", 1_000_000), StandRegel(3, "Cas", 10)]
    lijst = prijzenlijst(regels, ["5M"], 1_000_000)
    assert [(w.rsn, w.prijs) for w in lijst] == [("Anna", "5M"), ("Bo", "5M")]
    assert [w.rsn for w in prijzenlijst(regels, ["5M"], 1_000_000, 1)] == ["Anna"]
    assert "Anna, Bo" in doel_tekst("SOTW", "fishing", 1_000_000, regels)
    assert "Nog niemand" in doel_tekst("BOTW", "zulrah", 100, [])


def test_meer_dan_tien_winnaars_krijgen_hun_prijs():
    stand = bereken_stand([Deelnemer(f"Lid{i:02}", 100 - i) for i in range(20)])
    prijzen = schone_prijzen(["10M", "5M", "3M", *["1M"] * 12])
    assert len(prijzenlijst(stand.regels, prijzen)) == 15
    assert prijzen_tekst("BOTW", prijzen) == "🥇 10M\n🥈 5M\n🥉 3M\n4 t/m 15. 1M"
    assert len(schone_prijzen(["1M"] * 80)) == MAX_PRIJZEN


def test_in_velden_knipt_op_hele_regels():
    regels = [f"{i}. " + "x" * 60 for i in range(50)]
    velden = in_velden("\n".join(regels))
    assert len(velden) == 2 and all(len(v) <= 1024 for v in velden)
    getoond = "\n".join(velden).split("\n")
    assert getoond[:-1] == regels[:len(getoond) - 1]
    assert getoond[-1] == f"… en nog {50 - len(getoond) + 1}, zie het dashboard"
    assert in_velden("kort") == ["kort"]
