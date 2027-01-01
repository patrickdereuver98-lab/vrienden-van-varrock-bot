"""Tests voor BOTW/SOTW-logica."""

from datetime import datetime, timedelta, timezone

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
    valideer_event,
    volgende_week,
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
    for metric in ("", "zulrah", "woodcutting"):  # los event: boss of skill mag, hoeft niet
        valideer_event("LOS", metric, START, EIND, nu)
    with pytest.raises(EventFout):
        valideer_event("LOS", "onzin", START, EIND, nu)
    with pytest.raises(EventFout):
        valideer_event("BOTW", "zulrah", START, START + timedelta(days=40), nu)


def test_herinnering_een_uur_voor_start():
    assert soorten(bepaal_triggers(EV, START - timedelta(minutes=59), {AANGEK})) == [TriggerSoort.HERINNERING_START]
    assert bepaal_triggers(EV, START - timedelta(minutes=61), {AANGEK}) == []


def test_geen_losse_startmelding_of_dagelijkse_tussenstand():
    # Tijdens het event komt er niets extra's bij: de stand is één live bericht.
    al = {AANGEK, "event:e1:herinnering_start"}
    for nu in (START, START + timedelta(minutes=1), datetime(2026, 12, 21, 9, 0, tzinfo=UTC),
               datetime(2026, 12, 24, 17, 30, tzinfo=UTC), EIND - timedelta(minutes=61)):
        assert bepaal_triggers(EV, nu, al) == []


def test_hooguit_vier_berichten_per_event():
    al: set[str] = set()
    gestuurd = []
    nu = START - timedelta(days=2)
    while nu < EIND + timedelta(hours=2):
        for t in bepaal_triggers(EV, nu, al):
            gestuurd.append(t.soort)
            al.add(t.dedupe_sleutel)
            al.update(t.dekt)
        nu += timedelta(minutes=1)
    assert gestuurd == [TriggerSoort.AANKONDIGING, TriggerSoort.HERINNERING_START,
                        TriggerSoort.HERINNERING_EINDE, TriggerSoort.EINDE]


def test_laatste_uur_en_einde():
    al = {AANGEK, "event:e1:herinnering_start"}
    assert soorten(bepaal_triggers(EV, EIND - timedelta(minutes=30), al)) == [TriggerSoort.HERINNERING_EINDE]
    assert soorten(bepaal_triggers(EV, EIND, al | {"event:e1:herinnering_einde"})) == [TriggerSoort.EINDE]


def test_aankondiging_voor_nieuw_event():
    # Een event uit het dashboard heeft nog geen aankondiging: die komt als eerste.
    t = bepaal_triggers(EV, START - timedelta(days=2), set())
    assert soorten(t) == [TriggerSoort.AANKONDIGING]
    assert t[0].dedupe_sleutel == AANGEK and t[0].dekt == ()
    # Een event dat al loopt krijgt alleen de aankondiging, geen aparte startmelding.
    assert soorten(bepaal_triggers(EV, START + timedelta(minutes=1), set())) == [TriggerSoort.AANKONDIGING]


def test_late_aankondiging_vervangt_herinnering():
    # Aangemaakt een halfuur voor de start: alleen de aankondiging, de herinnering vervalt.
    t = bepaal_triggers(EV, START - timedelta(minutes=30), set())
    assert soorten(t) == [TriggerSoort.AANKONDIGING]
    assert t[0].dekt == ("event:e1:herinnering_start",)
    al = {AANGEK, *t[0].dekt}
    assert bepaal_triggers(EV, START - timedelta(minutes=29), al) == []
    # Aangemaakt in het laatste uur: idem voor de herinnering voor het einde.
    t = bepaal_triggers(EV, EIND - timedelta(minutes=10), set())
    assert soorten(t) == [TriggerSoort.AANKONDIGING] and t[0].dekt == ("event:e1:herinnering_einde",)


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
    assert lokale_tijd_tekst(START) == "zondag 20 december om 20:00"


def test_volgende_week_houdt_de_kloktijd():
    # 20:00 op vrijdag 26 maart 2027 is 19:00 UTC; na het verzetten van de klok is 20:00 al 18:00 UTC.
    start = datetime(2027, 3, 26, 19, tzinfo=timezone.utc)
    nieuw, eind = volgende_week(start, start + timedelta(hours=2), start + timedelta(hours=3))
    assert nieuw == datetime(2027, 4, 2, 18, tzinfo=timezone.utc)
    assert eind - nieuw == timedelta(hours=2)


def test_volgende_week_slaat_gemiste_weken_over():
    start = datetime(2027, 1, 1, 19, tzinfo=timezone.utc)
    nieuw, _ = volgende_week(start, start + timedelta(hours=2), start + timedelta(days=16))
    assert nieuw == start + timedelta(weeks=3)
