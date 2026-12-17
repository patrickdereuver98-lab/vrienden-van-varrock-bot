"""Tests voor BOTW/SOTW-logica."""

from datetime import datetime, time, timedelta, timezone

import pytest

from src.services.event_engine import (
    Deelnemer,
    EventFout,
    EventInfo,
    TriggerSoort,
    bepaal_triggers,
    bereken_stand,
    formatteer_getal,
    lokale_tijd_tekst,
    nieuwe_status,
    parse_lokale_tijd,
    parse_uur_minuut,
    valideer_event,
)

UTC = timezone.utc
START = datetime(2026, 12, 20, 19, 0, tzinfo=UTC)   # 20:00 Amsterdam
EIND = datetime(2026, 12, 27, 19, 0, tzinfo=UTC)
EV = EventInfo("e1", "BOTW", "Zulrah-week", "zulrah", START, EIND)
AANGEK = "event:e1:aankondiging"  # aankondiging is al gedaan


def soorten(triggers):
    return [t.soort for t in triggers]


def test_parse_lokale_tijd_winter_en_zomer():
    assert parse_lokale_tijd("2026-12-20 20:00") == datetime(2026, 12, 20, 19, 0, tzinfo=UTC)
    assert parse_lokale_tijd("20-07-2026 20:00") == datetime(2026, 7, 20, 18, 0, tzinfo=UTC)


def test_parse_lokale_tijd_fout():
    with pytest.raises(EventFout):
        parse_lokale_tijd("volgende week")


def test_valideer_event():
    nu = START - timedelta(days=1)
    valideer_event("BOTW", "zulrah", START, EIND, nu)
    valideer_event("SOTW", "woodcutting", START, EIND, nu)
    for args in [("BOTW", "woodcutting"), ("SOTW", "zulrah"), ("XOTW", "zulrah")]:
        with pytest.raises(EventFout):
            valideer_event(*args, START, EIND, nu)
    with pytest.raises(EventFout):
        valideer_event("BOTW", "zulrah", EIND, START, nu)
    with pytest.raises(EventFout):
        valideer_event("BOTW", "zulrah", START, START + timedelta(days=40), nu)


def test_herinnering_een_uur_voor_start():
    assert soorten(bepaal_triggers(EV, START - timedelta(minutes=59), {AANGEK})) == [TriggerSoort.HERINNERING_START]
    assert bepaal_triggers(EV, START - timedelta(minutes=61), {AANGEK}) == []


def test_start_trigger_eenmalig():
    t = bepaal_triggers(EV, START + timedelta(minutes=1), {AANGEK})
    assert soorten(t) == [TriggerSoort.START]
    assert bepaal_triggers(EV, START + timedelta(minutes=2), {AANGEK, t[0].dedupe_sleutel}) == []


def test_dagelijkse_update_om_tien_uur_amsterdam():
    voor = datetime(2026, 12, 21, 8, 59, tzinfo=UTC)   # 09:59 lokaal
    na = datetime(2026, 12, 21, 9, 0, tzinfo=UTC)      # 10:00 lokaal
    al = {AANGEK, "event:e1:start"}
    assert bepaal_triggers(EV, voor, al) == []
    t = bepaal_triggers(EV, na, al)
    assert soorten(t) == [TriggerSoort.DAGELIJKSE_UPDATE]
    assert t[0].dedupe_sleutel == "event:e1:dagelijkse_update:2026-12-21"


def test_geen_dagelijkse_update_voor_start_op_startdag():
    # Event start om 20:00; 10:00 op de startdag ligt vóór de start.
    nu = datetime(2026, 12, 20, 21, 0, tzinfo=UTC)
    assert TriggerSoort.DAGELIJKSE_UPDATE not in soorten(bepaal_triggers(EV, nu, {AANGEK, "event:e1:start"}))


def test_instelbare_dagelijkse_tijd():
    nu = datetime(2026, 12, 22, 17, 30, tzinfo=UTC)  # 18:30 lokaal
    t = bepaal_triggers(EV, nu, {AANGEK, "event:e1:start"}, dagelijkse_tijd=time(18, 0))
    assert soorten(t) == [TriggerSoort.DAGELIJKSE_UPDATE]


def test_laatste_uur_en_einde():
    al = {AANGEK, "event:e1:start", "event:e1:dagelijkse_update:2026-12-27"}
    assert soorten(bepaal_triggers(EV, EIND - timedelta(minutes=30), al)) == [TriggerSoort.HERINNERING_EINDE]
    assert soorten(bepaal_triggers(EV, EIND, al | {"event:e1:herinnering_einde"})) == [TriggerSoort.EINDE]


def test_aankondiging_voor_nieuw_event():
    # Een event uit het dashboard heeft nog geen aankondiging: die komt als eerste.
    t = bepaal_triggers(EV, START - timedelta(days=2), set())
    assert soorten(t) == [TriggerSoort.AANKONDIGING]
    assert t[0].dedupe_sleutel == AANGEK
    # Ook als het event al loopt, eerst de aankondiging en dan de start.
    assert soorten(bepaal_triggers(EV, START + timedelta(minutes=1), set())) == [
        TriggerSoort.AANKONDIGING, TriggerSoort.START]


def test_geen_aankondiging_na_einde():
    assert TriggerSoort.AANKONDIGING not in soorten(bepaal_triggers(EV, EIND, set()))


def test_annuleren_doet_niets():
    for status in ("annuleren", "geannuleerd"):
        ev = EventInfo("e1", "BOTW", "x", "zulrah", START, EIND, status=status)
        assert nieuwe_status(ev, EIND) == status


def test_geannuleerd_doet_niets():
    ev = EventInfo("e1", "BOTW", "x", "zulrah", START, EIND, status="geannuleerd")
    assert bepaal_triggers(ev, START + timedelta(hours=1), set()) == []


def test_nieuwe_status():
    assert nieuwe_status(EV, START - timedelta(hours=1)) == "gepland"
    assert nieuwe_status(EV, START) == "actief"
    assert nieuwe_status(EV, EIND) == "afgelopen"


def test_stand_met_gelijke_scores_en_nullen():
    stand = bereken_stand([
        Deelnemer("Bob", 50), Deelnemer("anna", 80), Deelnemer("Cas", 80), Deelnemer("Dirk", 0),
        Deelnemer("Eva", 10),
    ])
    assert [(r.positie, r.rsn, r.gained) for r in stand.regels] == [
        (1, "anna", 80), (1, "Cas", 80), (3, "Bob", 50), (4, "Eva", 10)]
    assert [w.rsn for w in stand.winnaars] == ["anna", "Cas"]


def test_stand_leeg():
    stand = bereken_stand([Deelnemer("x", 0)])
    assert stand.regels == [] and stand.winnaars == []


def test_hulpfuncties():
    assert formatteer_getal(1234567) == "1.234.567"
    assert parse_uur_minuut("9:05") == time(9, 5)
    with pytest.raises(EventFout):
        parse_uur_minuut("25:00")
    assert lokale_tijd_tekst(START) == "zondag 20 december om 20:00"
