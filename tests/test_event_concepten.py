"""Tests voor de live top 10, prijzen en automatische SOTW/BOTW-voorstellen."""

from datetime import datetime, time, timedelta, timezone

from src.services.event_concepten import OVERSLAAN, ConceptRegels, Eerder, kandidaten, stel_voor, volgende_start
from src.services.event_engine import (
    Deelnemer,
    StandRegel,
    eenheid,
    live_kop,
    live_top,
    prijzen_tekst,
    prijzenlijst,
    schone_prijzen,
    stand_verversen,
)
from src.services.instellingen import uit_rijen
from src.services.osrs import SKILLS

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
    assert uit_rijen({"event_prijzen": ["1M"]}).event_prijzen == ["1M"]
    assert uit_rijen({}).event_prijzen == ["10M gp", "5M gp", "2M gp"]


# ------------------------------------------------------------------ voorstellen
def test_volgende_start_op_vaste_dag_en_tijd():
    # Vrijdag 18-12 → zondag 20-12 20:00 Amsterdam = 19:00 UTC
    assert volgende_start(NU, ConceptRegels()) == datetime(2026, 12, 20, 19, 0, tzinfo=UTC)
    # Precies op het moment zelf telt nog mee
    zondag = datetime(2026, 12, 20, 19, 0, tzinfo=UTC)
    assert volgende_start(zondag, ConceptRegels()) == zondag
    # Zomertijd: 20:00 Amsterdam = 18:00 UTC
    assert volgende_start(datetime(2026, 7, 1, tzinfo=UTC), ConceptRegels(startdag=0, starttijd=time(20, 0))) \
        == datetime(2026, 7, 6, 18, 0, tzinfo=UTC)


def test_voorstel_zonder_geschiedenis():
    c = stel_voor("SOTW", [], NU, ["10M"])
    assert c is not None and c.metric in SKILLS
    assert c.starts_at == datetime(2026, 12, 20, 19, 0, tzinfo=UTC)
    assert c.ends_at == datetime(2026, 12, 27, 19, 0, tzinfo=UTC)
    assert c.prijzen == ["10M"] and c.title.endswith("-week") and "nog nooit" in c.reden
    assert stel_voor("SOTW", [], NU, ["10M"]) == c  # deterministisch


def test_voorstel_sluit_aan_op_lopend_event_en_herhaalt_niet():
    lopend = Eerder("zulrah", NU - timedelta(hours=1), NU + timedelta(days=7), bezet=True)
    c = stel_voor("BOTW", [lopend], NU, [])
    assert c.starts_at == lopend.ends_at
    assert c.metric != "zulrah" and c.metric not in OVERSLAAN


def test_voorstel_vermijdt_recent_en_afgewezen():
    eerder = [Eerder(s, NU - timedelta(days=7 * (i + 1)), NU - timedelta(days=7 * i), bezet=False)
              for i, s in enumerate(SKILLS[:10])]
    eerder.append(Eerder(SKILLS[10], NU, NU + timedelta(days=7), bezet=False, afgewezen=True))
    c = stel_voor("SOTW", eerder, NU, [])
    assert c.metric not in SKILLS[:11]


def test_voorstel_als_alles_recent_was_kiest_oudste():
    eerder = [Eerder(s, NU - timedelta(days=i + 1), NU - timedelta(days=i), bezet=False)
              for i, s in enumerate(SKILLS)]
    regels_oud = SKILLS[-1]  # het langst geleden
    c = stel_voor("SOTW", eerder, NU, [])
    assert c.metric == regels_oud and "voor het laatst" in c.reden


def test_geen_voorstel_als_ver_vooruit_gepland():
    gepland = Eerder("vorkath", NU + timedelta(days=20), NU + timedelta(days=27), bezet=True)
    assert stel_voor("BOTW", [gepland], NU, []) is None


def test_overslaan_lijst_bestaat_uit_echte_bosses():
    assert OVERSLAAN and OVERSLAAN.isdisjoint(kandidaten("BOTW"))
