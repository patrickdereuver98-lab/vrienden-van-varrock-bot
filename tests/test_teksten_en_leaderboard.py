"""Tests voor bewerkbare teksten, feature-schakelaars en de leaderboard-logica."""

import asyncio
from datetime import datetime, timezone

from src.services.event_engine import StandRegel
from src.services.gemini_writer import Feiten99, FeitenMax, GeminiWriter, fallback_99
from src.services.instellingen import FEATURES, uit_rijen
from src.services.leaderboard import (
    HofRegel,
    Winnaar,
    hall_of_fame,
    hof_tekst,
    podium,
    recente_tekst,
    recente_winnaars,
)
from src.services.teksten import (
    DEFINITIES,
    PER_KEY,
    max_lengte,
    onbekende_placeholders,
    tekst_of_standaard,
    vul_in,
)

UTC = timezone.utc


# ------------------------------------------------------------------ teksten
def test_vul_in_vervangt_en_laat_onbekend_staan():
    assert vul_in("Hoi {naam}, {onbekend}!", {"naam": "Jan"}) == "Hoi Jan, {onbekend}!"
    assert vul_in("{a} {a}", {"a": 1}) == "1 1"
    assert vul_in("{x}", {"x": None}) == "{x}"


def test_vul_in_kapt_af_op_limiet():
    assert len(vul_in("x" * 5000, {})) == 1900
    assert len(vul_in("x" * 5000, {}, limiet=4000)) == 4000


def test_tekst_of_standaard():
    assert tekst_of_standaard("clanregels", {}) == PER_KEY["clanregels"].standaard
    assert tekst_of_standaard("clanregels", {"clanregels": "   "}) == PER_KEY["clanregels"].standaard
    assert tekst_of_standaard("clanregels", {"clanregels": "Wees aardig"}) == "Wees aardig"


def test_standaardteksten_gebruiken_alleen_bekende_placeholders():
    for d in DEFINITIES:
        assert onbekende_placeholders(d.key, d.standaard) == [], d.key
        assert len(d.standaard) <= max_lengte(d.key)


def test_onbekende_placeholders():
    assert onbekende_placeholders("welkom_dm", "Hoi {naam} {nam} {nam}") == ["nam"]


def test_felicitatie_volgt_sjabloon_zonder_ai():
    f = Feiten99("Jan", "<@1>", "woodcutting", 3)
    assert fallback_99(f, "{wie} heeft 99 {skill} ({aantal_99s})") == "<@1> (Jan) heeft 99 Woodcutting (3)"
    w = GeminiWriter(api_key=None)
    assert asyncio.run(w.schrijf_99(f, sjabloon="gz {skill}", ai=False)) == "gz Woodcutting"
    assert asyncio.run(w.schrijf_max(FeitenMax("Jan", None, 23), sjabloon="max {wie}", ai=False)) == "max Jan"


# ------------------------------------------------------------------ features
def test_features_standaard_aan_en_uit_te_zetten():
    inst = uit_rijen({})
    assert all(inst.aan(k) for k in FEATURES)
    inst = uit_rijen({"feature_welkom": False, "feature_events": "onzin"})
    assert not inst.aan("welkom")
    assert inst.aan("events")  # ongeldige waarde = standaard (aan)


def test_welkomkanaal_volgt_testmodus():
    inst = uit_rijen({"test_mode": True, "channel_welkom": "5", "channel_test": "9"})
    assert inst.kanaal_voor("welkom") == 9
    inst.test_mode = False
    assert inst.kanaal_voor("welkom") == 5


# ------------------------------------------------------------------ leaderboard
def _w(titel, dag, positie, rsn, type_="BOTW", gained=10):
    return Winnaar(type_, titel, "zulrah", datetime(2026, 12, dag, 19, tzinfo=UTC), positie, rsn, gained)


WINNAARS = [
    _w("Week 1", 1, 1, "Anna"), _w("Week 1", 1, 2, "Bob"), _w("Week 1", 1, 3, "Cas"),
    _w("Week 2", 8, 1, "bob"), _w("Week 2", 8, 2, "Anna"),
    _w("Week 3", 15, 1, "Anna", type_="SOTW"), _w("Week 3", 15, 1, "Dirk", type_="SOTW"),
]


def test_podium_neemt_gedeelde_plekken_mee():
    regels = [StandRegel(1, "a", 9), StandRegel(2, "b", 5), StandRegel(3, "c", 4), StandRegel(3, "d", 4),
              StandRegel(5, "e", 1)]
    assert [r.rsn for r in podium(regels)] == ["a", "b", "c", "d"]


def test_hall_of_fame_telt_winsten_en_podiums_met_gedeelde_posities():
    hof = hall_of_fame(WINNAARS)
    assert hof[0] == HofRegel(1, "Anna", 2, 3)
    # Bob en bob zijn dezelfde speler; de nieuwste schrijfwijze wint.
    assert hof[1] == HofRegel(2, "bob", 1, 2)
    assert hof[2] == HofRegel(3, "Dirk", 1, 1)
    assert hof[3] == HofRegel(4, "Cas", 0, 1)


def test_hall_of_fame_gelijke_stand_deelt_positie():
    hof = hall_of_fame([_w("A", 1, 1, "X"), _w("B", 2, 1, "Y")])
    assert [(r.positie, r.rsn) for r in hof] == [(1, "X"), (1, "Y")]


def test_recente_winnaars_nieuwste_eerst_met_gedeelde_winst():
    recent = recente_winnaars(WINNAARS, aantal=2)
    assert [(w.event_titel, w.rsn) for w in recent] == [("Week 3", "Anna"), ("Week 3", "Dirk"), ("Week 2", "bob")]


def test_weergave():
    assert hof_tekst([]) == "Nog geen afgelopen events."
    assert "🥇 Anna — 2 winsten, 3× podium" in hof_tekst(hall_of_fame(WINNAARS))
    assert "1 winst," in hof_tekst([HofRegel(1, "X", 1, 1)])
    tekst = recente_tekst([_w("Week 1", 1, 1, "Anna", gained=1234)])
    assert "**Anna** met 1.234 kills · 01-12-2026" in tekst


def test_parse_discord_id():
    import pytest

    from src.services.instellingen import parse_discord_id
    assert parse_discord_id("") is None
    assert parse_discord_id(" 123456789012345678 ") == "123456789012345678"
    assert parse_discord_id("<#123456789012345678>") == "123456789012345678"
    for fout in ("abc", "123", "1" * 25):
        with pytest.raises(ValueError):
            parse_discord_id(fout)
