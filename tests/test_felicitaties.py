"""Felicitaties: woordgrappen, afwisseling in toon en nergens een tag."""

import asyncio
from types import SimpleNamespace

import pytest

from src.gedeeld import laad
from src.services.felicitaties import ALGEMEEN, GRAPPEN, plagend
from src.services.gemini_writer import Feiten99, FeitenMax, GeminiWriter, fallback_99, fallback_max
from src.services.osrs import metric_label
from src.services.teksten import PER_KEY, kies_versie, versies, vul_in
from src.services.tekstfilter import ongepast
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
    regels = {vul_in(v, waarden) for v in versies(PER_KEY["rankup"].standaard)}
    assert len(regels) == 6
    assert all(r.startswith("**Jan**\nBulwark → **Warden**\n") and "90 dagen" in r and "@" not in r for r in regels)


# ---------------------------------------------------------------------- harde grens
@pytest.mark.parametrize("tekst", [
    "Nu ben je klaar om je eigen moeder te vermoorden voor een betere drop.",
    "Nu ben je pas echt een masochist in het kwadraat.",
    "Zelfs je vriendin zoekt je niet meer, maar je vrouw ook niet.",
    "Lekker seksueel gefrustreerd na die grind.",
])
def test_ongepaste_ai_tekst_wordt_gevonden(tekst):
    assert ongepast(tekst)


def test_gewone_felicitatie_en_eigen_naam_worden_niet_geblokkeerd():
    assert not ongepast("Hoera, dikke gz! Monsterlijke cape, de hele clanfamilie klapt.")
    assert not ongepast("Gefeliciteerd Dood Paard met 99 Slayer!", "Dood Paard slayer")


def test_vaste_grappen_komen_door_het_filter():
    for skill, grappen in GRAPPEN.items():
        for grap in grappen:
            assert not ongepast(grap.format(wie="Jan", skill=skill)), grap


def test_ongepaste_ai_tekst_wordt_vervangen_door_de_vaste_felicitatie():
    f = Feiten99("Mc gerda", "slayer", 9)
    nep = NepGemini("Gefeliciteerd Mc gerda! Nu kun je je eigen moeder vermoorden.")
    tekst = asyncio.run(GeminiWriter(api_key=None, client=nep).schrijf_99(f))
    assert tekst == fallback_99(f)
    assert len(nep.opdrachten) == 3  # eerst twee keer opnieuw proberen


def test_na_een_afgekeurde_tekst_schrijft_gemini_een_nieuwe():
    nep = NepGemini("")
    antwoorden = iter(["Jan, vermoord ze allemaal!", "Gefeliciteerd Jan met 99 Slayer!"])

    async def genereer(model, contents, config):
        nep.opdrachten.append((contents, config.system_instruction))
        return SimpleNamespace(text=next(antwoorden))

    nep.aio.models.generate_content = genereer
    tekst = asyncio.run(GeminiWriter(api_key=None, client=nep).schrijf_99(Feiten99("Jan", "slayer", 1)))
    assert tekst == "Gefeliciteerd Jan met 99 Slayer!"
    assert "afgekeurd" in nep.opdrachten[1][0] and "vermoord" in nep.opdrachten[1][0]
