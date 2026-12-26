"""Felicitaties: woordgrappen, afwisseling in toon en nergens een tag."""

import asyncio

from src.gedeeld import laad
from src.services.felicitaties import ALGEMEEN, GRAPPEN, plagend
from src.services.gemini_writer import Feiten99, FeitenMax, GeminiWriter, fallback_99, fallback_max
from src.services.osrs import metric_label
from src.services.teksten import PER_KEY, kies_versie, vul_in
from tests.test_gemini_berichtjes import NepGemini

NAMEN = [f"Speler {i}" for i in range(40)]


def test_elke_skill_heeft_grappen_met_naam_en_skill():
    assert set(GRAPPEN) == set(laad("osrs")["skills"])
    for skill, grappen in GRAPPEN.items():
        for g in grappen:
            assert "{wie}" in g and f"{metric_label(skill)}! Je bent vanaf nu echt" in g and "@" not in g, g
    assert all("{wie}" in g and "{skill}" in g for g in ALGEMEEN)


def test_vaste_felicitatie_wisselt_af_en_vult_alles_in():
    for skill in [*GRAPPEN, "onbekende_skill"]:
        teksten = {fallback_99(Feiten99(n, skill, 1)).replace(n, "X") for n in NAMEN}
        assert len(teksten) == (3 if skill in GRAPPEN else 2)
        assert all("Je bent vanaf nu echt" in t for t in teksten)
        assert all("{" not in t and "---" not in t and "@" not in t and "99" in t for t in teksten)
    assert fallback_99(Feiten99("Jan", "mining", 1)) == fallback_99(Feiten99("Jan", "mining", 1))
    assert len({fallback_max(FeitenMax(n, 23)).replace(n, "X") for n in NAMEN}) == 3


def test_ai_opdracht_wisselt_plagend_en_aardig_af():
    tonen = {plagend(n, "mining") for n in NAMEN}
    assert tonen == {True, False}
    for n in NAMEN[:10]:
        nep = NepGemini(f"Gz {n}!")
        asyncio.run(GeminiWriter(api_key=None, client=nep).schrijf_99(Feiten99(n, "mining", 2)))
        opdracht = nep.opdrachten[0][0]
        assert ("vriendelijke sneer" in opdracht) is plagend(n, "mining")
        assert "{" not in opdracht and "<@" not in opdracht


def test_kies_versie_en_rankupregels():
    assert kies_versie("A", "x") == "A" and kies_versie(" \n---\n", "x") == ""
    waarden = {"rsn": "Jan", "van": "Bulwark", "naar": "Warden", "dagen": 90}
    regels = {vul_in(kies_versie(PER_KEY["rankup"].standaard, f"rank_up:{n}"), waarden) for n in NAMEN}
    assert len(regels) == 4
    assert all("Bulwark → **Warden**" in r and "90 dagen" in r and "@" not in r and "\n" not in r for r in regels)
