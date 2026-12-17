"""Tests voor 99/Max-detectie."""

from src.services.osrs import SKILLS
from src.services.progression_engine import detecteer_mijlpalen, is_max


def levels(standaard=50, **override):
    d = {s: standaard for s in SKILLS}
    d.update(override)
    return d


def test_baseline_post_niets():
    r = detecteer_mijlpalen("a", {}, levels(attack=99, cooking=99), baseline_klaar=False)
    assert r.nieuwe_mijlpalen == []
    assert {m.skill for m in r.baseline_mijlpalen} == {"attack", "cooking"}


def test_nieuwe_99_wordt_gedetecteerd():
    r = detecteer_mijlpalen("a", levels(attack=98), levels(attack=99), baseline_klaar=True)
    assert [(m.soort, m.skill, m.aantal_99s) for m in r.nieuwe_mijlpalen] == [("level_99", "attack", 1)]


def test_bestaande_99_niet_opnieuw():
    r = detecteer_mijlpalen("a", levels(attack=99), levels(attack=99), baseline_klaar=True)
    assert r.nieuwe_mijlpalen == []


def test_dedupe_via_log():
    r = detecteer_mijlpalen("a", levels(attack=98), levels(attack=99), True, {"99:a:attack"})
    assert r.nieuwe_mijlpalen == []


def test_max_en_laatste_99_samen():
    vorig = levels(99, hunter=98)
    nieuw = levels(99)
    r = detecteer_mijlpalen("a", vorig, nieuw, baseline_klaar=True)
    soorten = sorted((m.soort, m.skill) for m in r.nieuwe_mijlpalen)
    assert soorten == [("level_99", "hunter"), ("max", None)]
    assert all(m.aantal_99s == 23 for m in r.nieuwe_mijlpalen)


def test_geen_vorige_snapshot_is_baseline():
    r = detecteer_mijlpalen("a", {}, levels(attack=99), baseline_klaar=True)
    assert r.nieuwe_mijlpalen == [] and len(r.baseline_mijlpalen) == 1


def test_is_max():
    assert is_max(levels(99))
    assert not is_max(levels(99, construction=98))


def test_dedupe_sleutels():
    r = detecteer_mijlpalen("x", levels(99, hunter=98), levels(99), True)
    assert {m.dedupe_sleutel for m in r.nieuwe_mijlpalen} == {"99:x:hunter", "max:x"}
