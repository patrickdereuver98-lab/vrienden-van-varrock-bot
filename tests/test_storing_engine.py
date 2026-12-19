"""Tests voor de storingsbewaking: wanneer melden, en nooit dubbel."""

from datetime import datetime, timedelta, timezone

from src.services.storing_engine import (
    Actie,
    KoppelingStaat,
    dashboard_gelukt,
    duur_tekst,
    hersteld_tekst,
    offline_tekst,
    storing_tekst,
    verwerk,
)

T0 = datetime(2026, 12, 19, 7, 0, tzinfo=timezone.utc)  # 08:00 in Amsterdam


def _na(minuten: int) -> datetime:
    return T0 + timedelta(minutes=minuten)


def test_een_hapering_is_nog_geen_storing():
    s, actie = verwerk(KoppelingStaat("wom", staat="ok"), False, "time-out", T0)
    assert actie is Actie.GEEN and s.staat == "ok" and s.fouten_op_rij == 1
    s, actie = verwerk(s, True, None, _na(10))
    assert actie is Actie.GEEN and s.fouten_op_rij == 0


def test_storing_wordt_een_keer_gemeld_en_bij_herstel_bewerkt():
    s = KoppelingStaat("wom", staat="ok")
    s, a1 = verwerk(s, False, "time-out", T0)
    s, a2 = verwerk(s, False, "time-out", _na(10))
    assert (a1, a2) == (Actie.GEEN, Actie.MELD)
    assert s.staat == "storing" and s.storing_sinds == _na(10)
    s = KoppelingStaat(**{**s.__dict__, "kanaal_id": "1", "bericht_id": "2"})  # bericht geplaatst
    for i in range(3, 8):  # blijft plat: geen nieuwe berichten
        s, a = verwerk(s, False, "nog steeds", _na(i * 10))
        assert a is Actie.GEEN
    s, a = verwerk(s, True, None, _na(80))
    assert a is Actie.HERSTEL and s.staat == "ok" and s.hersteld_op == _na(80)
    assert s.bericht_id == "2"


def test_herstel_zonder_geplaatst_bericht_bewerkt_niets():
    s = KoppelingStaat("wom", staat="storing", fouten_op_rij=3, storing_sinds=T0)
    s, a = verwerk(s, True, None, _na(10))
    assert a is Actie.GEEN and s.staat == "ok"


def test_snel_weer_storing_bewerkt_hetzelfde_bericht():
    s = KoppelingStaat("wom", staat="ok", hersteld_op=T0, kanaal_id="1", bericht_id="2")
    s, _ = verwerk(s, False, "x", _na(5))
    s, a = verwerk(s, False, "x", _na(15))
    assert a is Actie.WEER_STORING and s.bericht_id == "2"


def test_lang_na_herstel_komt_er_een_nieuw_bericht():
    s = KoppelingStaat("wom", staat="ok", hersteld_op=T0, kanaal_id="1", bericht_id="2")
    s, _ = verwerk(s, False, "x", _na(60))
    s, a = verwerk(s, False, "x", _na(70))
    assert a is Actie.MELD and s.bericht_id is None


def test_drempel_een_meldt_meteen():
    s, a = verwerk(KoppelingStaat("dashboard"), False, "3 fouten", T0, drempel=1)
    assert a is Actie.MELD


def test_geen_gegevens_verandert_niets():
    storing = KoppelingStaat("gemini", staat="storing", fouten_op_rij=2)
    assert verwerk(storing, None, None, T0) == (storing, Actie.GEEN)
    s, a = verwerk(KoppelingStaat("gemini"), None, "Geen sleutel", T0)
    assert a is Actie.GEEN and s.staat == "onbekend" and s.detail == "Geen sleutel"


def test_teksten_in_nederlandse_tijd():
    s = KoppelingStaat("wom", staat="storing", detail="Time-out.", storing_sinds=T0)
    assert storing_tekst(s).startswith("🔴 **Storing: Wise Old Man** sinds 08:00.\nTime-out.")
    s = KoppelingStaat("wom", storing_sinds=T0, hersteld_op=_na(95))
    assert hersteld_tekst(s) == ("✅ **Opgelost: Wise Old Man**. Storing van 08:00 tot 09:35 (1 u 35 min). "
                                 "Alles werkt weer.")


def test_duur_tekst():
    assert duur_tekst(T0, _na(0)) == "1 min"
    assert duur_tekst(T0, _na(60)) == "1 u"
    assert duur_tekst(T0, _na(60 * 26)) == "1 d 2 u"


def test_offline_melding_alleen_na_lange_stilte():
    assert offline_tekst(T0, _na(3)) is None  # gewone herstart (deploy)
    tekst = offline_tekst(T0, _na(45))
    assert tekst and "08:00 tot 08:45 (45 min)" in tekst


def test_dashboard_een_losse_fout_is_geen_storing():
    assert dashboard_gelukt(0) and dashboard_gelukt(2)
    assert not dashboard_gelukt(3)


def test_niet_geplaatst_storingsbericht_wordt_opnieuw_geprobeerd():
    s = KoppelingStaat("supabase", staat="storing", fouten_op_rij=2, storing_sinds=T0)
    _, a = verwerk(s, False, "x", _na(10))
    assert a is Actie.MELD


def test_gemini_losse_fouten_met_rust_ertussen_geen_storing():
    s, _ = verwerk(KoppelingStaat("gemini", staat="ok"), False, "time-out", T0)
    s, _ = verwerk(s, None, None, _na(10), reset_bij_geen=True)
    s, a = verwerk(s, False, "time-out", _na(240))
    assert a is Actie.GEEN and s.staat == "ok" and s.fouten_op_rij == 1
