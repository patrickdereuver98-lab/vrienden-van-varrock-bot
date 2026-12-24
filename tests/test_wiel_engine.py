"""Wheel of Pets: loten, planning, screenshots beoordelen, leaderboard en het plaatje."""

import io
from datetime import datetime, timezone

import pytest
from PIL import Image

from src.gedeeld import laad
from src.services.wiel_engine import (
    AFGEKEURD,
    GOEDGEKEURD,
    TWIJFEL,
    OpHetWiel,
    PetLezing,
    aankondigen_nu,
    beslis,
    config_uit_json,
    kies_pet,
    leaderboard,
    leaderboard_regels,
    lees_pet_antwoord,
    nieuwe_pets,
    pets_uit_wiki,
    plus_maanden,
    uiterlijk,
    zoek_keuzes,
    zoek_pet,
)
from src.services.wiel_plaatje import MAAT, teken_gif, verklein


def utc(*a):
    return datetime(*a, tzinfo=timezone.utc)


WIEL = [OpHetWiel("r1", "PvM", "Vorki", utc(2026, 12, 1)), OpHetWiel("r2", "Skilling", "Phoenix", utc(2026, 12, 1))]


def lezing(**kw):
    basis = dict(pet="Vorki", bewijs="collection_log", rsn="Zezima", zekerheid=0.95, datum="2026-12-24")
    return PetLezing(**{**basis, **kw})


def test_zonder_datum_kijkt_staff_de_datum_na():
    besluit = beslis(lezing(datum=""), WIEL, ["zezima"])
    assert besluit.status == TWIJFEL and "check de datum" in besluit.reden


def test_goedgekeurd_met_naam_en_eigen_rsn():
    besluit = beslis(lezing(), WIEL, ["zezima"])
    assert besluit.status == GOEDGEKEURD and besluit.ronde.ronde_id == "r1"


@pytest.mark.parametrize(("kw", "rsns", "status"), [
    ({"pet": "Olmlet"}, ["zezima"], AFGEKEURD),                          # niet op het wiel
    ({"pet": "", "bewijs": "geen"}, ["zezima"], AFGEKEURD),              # geen pet te zien
    ({"pet": "", "bewijs": "volger_melding"}, ["zezima"], TWIJFEL),      # dubbele pet: geen naam
    ({"pet": "", "bewijs": "volger_melding", "pet_in_beeld": "Vorki"}, ["zezima"], TWIJFEL),
    ({"bewijs": "geen"}, ["zezima"], TWIJFEL),                           # naam zonder melding
    ({"rsn": "Iemand anders"}, ["zezima"], TWIJFEL),
    ({"rsn": ""}, ["zezima"], TWIJFEL),
    ({}, [], TWIJFEL),                                                   # Discord niet gekoppeld
    ({"zekerheid": 0.5}, ["zezima"], TWIJFEL),
    ({"lijkt_bewerkt": True}, ["zezima"], TWIJFEL),
    ({"datum": "2026-11-20"}, ["zezima"], AFGEKEURD),                    # van vóór de ronde
])
def test_twijfel_en_afkeuren(kw, rsns, status):
    assert beslis(lezing(**kw), WIEL, rsns).status == status


def test_onleesbaar_is_twijfel_en_antwoord_wordt_gelezen():
    assert beslis(None, WIEL, ["zezima"]).status == TWIJFEL
    assert lees_pet_antwoord("geen json") is None
    gelezen = lees_pet_antwoord('```json\n{"pet": "Vorki", "bewijs": "clanbericht", "zekerheid": "0.9"}\n```')
    assert (gelezen.pet, gelezen.bewijs, gelezen.zekerheid) == ("Vorki", "clanbericht", 0.9)


def test_petnamen_soepel_vergelijken():
    namen = ["Pet Snakeling", "Vet'ion Jr.", "Rift guardian"]
    assert zoek_pet("snakeling", namen) == "Pet Snakeling"
    assert zoek_pet("Vet’ion jr.", namen) == "Vet'ion Jr."
    assert zoek_pet("Rift guardian (fire)", namen) == "Rift guardian"
    assert zoek_pet("", namen) is None


def test_loten_slaat_de_laatste_pets_over():
    assert all(kies_pet(["a", "b", "c"], ["a", "b"]) == "c" for _ in range(20))
    assert kies_pet(["a"], ["a"]) == "a"
    assert all(kies_pet(["a", "b"], ["a", "b"]) == "b" for _ in range(20))  # oudste vervalt eerst
    with pytest.raises(ValueError):
        kies_pet([])


def test_planning_per_maand():
    jan = utc(2027, 1, 31, 19, 0)
    assert plus_maanden(jan, 1).date().isoformat() == "2027-02-28"
    # Zomertijd: 20:00 Nederlandse tijd blijft 20:00.
    assert plus_maanden(utc(2027, 3, 1, 19, 0), 1) == utc(2027, 4, 1, 18, 0)
    # Eigen klok per wiel: een maand na de draai, om 20:00 Nederlandse tijd.
    assert uiterlijk(utc(2027, 3, 24, 9, 30), 1) == utc(2027, 4, 24, 18, 0)
    assert uiterlijk(jan, 0) is None
    volgende = utc(2027, 2, 1, 19, 0)
    assert aankondigen_nu(utc(2027, 1, 26), volgende, 7)
    assert not aankondigen_nu(utc(2027, 1, 20), volgende, 7)
    assert not aankondigen_nu(utc(2027, 1, 26), volgende, 0)


def test_instellingen_met_veilige_standaard():
    cfg = config_uit_json({"elke_maanden": "99", "aankondig_dagen": "x", "rol_id": "123", "prijs": "1m"})
    assert (cfg.elke_maanden, cfg.aankondig_dagen, cfg.rol_id, cfg.prijs) == (12, 7, 123, "1m")
    assert cfg.rol_voor("Skilling") == 123
    apart = config_uit_json({"rol_id": "1", "rol_id_skilling": "2"})
    assert (apart.rol_voor("PvM"), apart.rol_voor("Skilling")) == (1, 2)
    assert config_uit_json(None).prijs == "5.000.000 gp"


def test_leaderboard_meeste_eerst_en_gelijk_wie_het_eerst_was():
    stand = leaderboard([("b", "Bob", "Vorki", utc(2026, 1, 2)), ("a", "Ann", "Phoenix", utc(2026, 1, 1)),
                         ("c", "Cas", "Olmlet", utc(2026, 1, 3)), ("c", "Cas", "Heron", utc(2026, 1, 4))])
    assert [(j.naam, j.aantal, j.pets) for j in stand] == [
        ("Cas", 2, ("Olmlet", "Heron")), ("Ann", 1, ("Phoenix",)), ("Bob", 1, ("Vorki",))]
    assert "**Cas**: 2 pets (Olmlet, Heron)" in leaderboard_regels(stand)


def test_nieuwe_pets_van_de_wiki_alleen_bij_een_herkenbare_pagina():
    bekend = [p["naam"] for p in laad("pets")["pets"]]
    rijen = "".join(f'<tr><td><a href="/w/x" title="File:x.png"></a><a href="/w/y" title="{n}">{n}</a></td>'
                    '<td><a title="Bron">b</a></td></tr>' for n in [*bekend, "Nieuwe pet"])
    assert nieuwe_pets(pets_uit_wiki(f"<table>{rijen}</table>"), bekend) == ["Nieuwe pet"]
    assert nieuwe_pets(["Iets anders"], bekend) == []


def test_gif_eindigt_op_de_winnaar_en_past_in_discord():
    namen = [p["naam"] for p in laad("pets")["pets"] if p["categorie"] == "PvM"]
    data = teken_gif(namen, 3, kop="PvM", zaad="x")
    assert len(data) < 10 * 1024 * 1024
    beeld = Image.open(io.BytesIO(data))
    assert beeld.size == (MAAT, MAAT) and beeld.n_frames > 20 and "loop" not in beeld.info
    with pytest.raises(ValueError):
        teken_gif(namen, len(namen))


def test_zoeken_op_petnaam_of_boss():
    bronnen = {p["naam"]: p.get("bron", "") for p in laad("pets")["pets"]}
    namen = list(bronnen)
    assert zoek_keuzes("king black dragon", namen, bronnen) == ["Prince Black Dragon"]
    assert zoek_keuzes("vork", namen, bronnen)[0] == "Vorki"
    assert len(zoek_keuzes("", namen, bronnen)) == len(namen)


def test_grote_screenshot_wordt_verkleind():
    buf = io.BytesIO()
    Image.effect_noise((3000, 2000), 90).convert("RGB").save(buf, "PNG")
    data, mime = verklein(buf.getvalue(), 8 * 1024 * 1024)
    assert mime == "image/jpeg" and len(data) <= 8 * 1024 * 1024
    assert verklein(b"geen plaatje", 1000) is None
