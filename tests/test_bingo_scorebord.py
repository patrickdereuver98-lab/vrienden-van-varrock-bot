"""Live scorebord en geschiedenis van de PvM-bingo (puur rekenwerk en het overzichtsplaatje)."""

import io
from datetime import datetime, timezone

from PIL import Image

from src.services.bingo_engine import GOEDGEKEURD, TWIJFEL, Team, Vakje
from src.services.bingo_kaart import MiniKaart, teken_overzicht
from src.services.bingo_scorebord import (
    eindstand,
    is_verlopen,
    recente_afvinkingen,
    scorebord_tekst,
    stand_sleutel,
    uitslag_json,
    winnaar_tekst,
)

VAKJES = [Vakje("a", 0, "Twisted bow"), Vakje("b", 1, "Tanzanite fang"),
          Vakje("c", 2, "Dragon warhammer"), Vakje("d", 3, "Bow of faerdhinen")]
TEAMS = [Team("t1", "Rood"), Team("t2", "Blauw"), Team("t3", "Groen")]


def inz(team, vakje, naam="Jan", status=GOEDGEKEURD, tijd="1", item=None, bron="discord", id_=None):
    return {"id": id_ or f"{team}{vakje}{tijd}", "team_id": team, "vakje_id": vakje, "status": status,
            "naam": naam, "created_at": tijd, "item": item, "bron": bron}


def test_eindstand_lijnen_dan_vakjes_en_gedeelde_plek():
    inzendingen = [inz("t1", "a"), inz("t1", "b", "Piet", tijd="2"),            # bovenste rij: 1 lijn
                   inz("t2", "a", tijd="3"), inz("t2", "d", "Kees", tijd="4"),  # diagonaal: 1 lijn
                   inz("t3", "c", tijd="5"), inz("t3", "b", status=TWIJFEL, tijd="6")]
    plekken = eindstand(2, TEAMS, VAKJES, inzendingen)
    assert [(p.team, p.plek) for p in plekken] == [("Blauw", 1), ("Rood", 1), ("Groen", 3)]
    assert plekken[2].vakjes == 1 and plekken[2].lijnen == 0 and plekken[2].af == frozenset({2})
    assert plekken[0].drops == 2


def test_eindstand_topper_telt_geen_handmatige_afvinkingen():
    inzendingen = [inz("t1", "a", "Piet", tijd="1"), inz("t1", "b", "Piet", tijd="2"),
                   inz("t1", "c", "Jan", tijd="3"), inz("t1", "d", "staff@x", tijd="4", bron="handmatig")]
    rood = next(p for p in eindstand(2, TEAMS, VAKJES, inzendingen) if p.team == "Rood")
    assert rood.topper == "Piet" and rood.drops == 4 and rood.vol


def test_stand_sleutel_verandert_alleen_bij_echte_wijziging():
    basis = [inz("t1", "a"), inz("t1", "b", status=TWIJFEL)]
    sleutel = stand_sleutel(basis, TEAMS)
    assert stand_sleutel(list(reversed(basis)), TEAMS) == sleutel          # volgorde maakt niet uit
    assert stand_sleutel([*basis, inz("t2", "c", status=TWIJFEL)], TEAMS) == sleutel  # twijfel telt niet
    assert stand_sleutel([*basis, inz("t2", "c")], TEAMS) != sleutel
    assert stand_sleutel(basis, [Team("t1", "Rood 2"), *TEAMS[1:]]) != sleutel  # teamnaam gewijzigd


def test_recente_afvinkingen_nieuwste_eerst():
    inzendingen = [inz("t1", "a", tijd="1"), inz("t2", "c", "Kees", tijd="3", item="Dragon warhammer"),
                   inz("t1", "b", tijd="2"), inz("t1", "weg", tijd="9")]
    recent = recente_afvinkingen(VAKJES, TEAMS, inzendingen, aantal=2)
    assert [(a.team, a.tegel, a.naam) for a in recent] == [("Blauw", 3, "Kees"), ("Rood", 2, "Jan")]


def test_scorebord_tekst_live_en_eind():
    inzendingen = [inz("t1", "a"), inz("t1", "b", tijd="2")]
    plekken = eindstand(2, TEAMS, VAKJES, inzendingen)
    live = scorebord_tekst(plekken, recente_afvinkingen(VAKJES, TEAMS, inzendingen))
    assert live.startswith("🥇 **Rood**: 2/4 vakjes · 1 lijn") and "Laatst afgevinkt" in live
    eind = scorebord_tekst(plekken, [], eind=True)
    assert eind.startswith("🏆 Gewonnen door **Rood**!") and "Meeste drops" in eind
    assert "Gewonnen" not in scorebord_tekst(eindstand(2, TEAMS, VAKJES, []), [], eind=True)
    assert scorebord_tekst([], []) == "Nog geen teams."


def test_uitslag_en_winnaar_tekst():
    uitslag = uitslag_json(eindstand(2, TEAMS, VAKJES, [inz("t1", "a"), inz("t1", "b", tijd="2"),
                                                       inz("t2", "a", tijd="3"), inz("t2", "d", tijd="4")]))
    assert uitslag[0] == {"plek": 1, "team": "Blauw", "vakjes": 2, "totaal": 4, "lijnen": 1, "vol": False,
                          "drops": 2, "topper": "Jan"}
    assert winnaar_tekst(uitslag) == "Blauw en Rood (2/4 vakjes · 1 lijn)"
    assert winnaar_tekst(None) == "geen uitslag"
    assert winnaar_tekst(uitslag_json(eindstand(2, TEAMS, VAKJES, []))) == "geen winnaar"


def test_teken_overzicht_geeft_png():
    teams = [MiniKaart(f"Team {i}", i, frozenset({0, 4}), "2/25 vakjes · 0 lijnen") for i in range(1, 6)]
    img = Image.open(io.BytesIO(teken_overzicht("Winterbingo", 5, teams, "Live stand")))
    assert img.format == "PNG" and img.height > 300  # vijf teams = twee rijen
    leeg = Image.open(io.BytesIO(teken_overzicht("Leeg", 3, [])))
    assert leeg.format == "PNG"


def test_is_verlopen():
    nu = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)
    assert is_verlopen({"status": "actief", "eind_op": "2026-12-24T11:59:00+00:00"}, nu)
    assert not is_verlopen({"status": "actief", "eind_op": "2026-12-24T12:01:00+00:00"}, nu)
    assert not is_verlopen({"status": "actief", "eind_op": None}, nu)
    assert not is_verlopen({"status": "concept", "eind_op": "2026-12-01T00:00:00+00:00"}, nu)
