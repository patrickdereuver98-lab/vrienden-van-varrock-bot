"""Icoon-check: Barrows-kist zoeken en items aan hun icoon herkennen.

De kisten zijn uitgeknipt uit echte screenshots van het Barrows-event (19-12, zonder namen erop);
de iconen zijn de inventaris-iconen zoals de wiki ze heeft.
"""

from pathlib import Path

import cv2
import numpy as np
import pytest

from src.services.icoon_herkenning import IcoonLezing, IcoonVondst, lees_iconen, lezing_json

MAP = Path(__file__).with_name("fixtures") / "iconen"
ICONEN = {
    "Verac's flail": "veracs_flail", "Verac's brassard": "veracs_brassard", "Dharok's helm": "dharoks_helm",
    "Dharok's platelegs": "dharoks_platelegs", "Ahrim's hood": "ahrims_hood", "Torag's platelegs": "torags_platelegs",
    "Karil's crossbow": "karils_crossbow", "Guthan's warspear": "guthans_warspear",
}


@pytest.fixture(scope="module")
def iconen() -> dict[str, bytes]:
    return {naam: (MAP / f"{bestand}.png").read_bytes() for naam, bestand in ICONEN.items()}


def scherm(kist: str | None, *, schaal: float = 1.0, manier: int = cv2.INTER_NEAREST,
           inventaris: str | None = None) -> bytes:
    """Een nep-spelscherm (donkere ruis) met de kist erop, en eventueel een item 'in de inventaris'."""
    rng = np.random.default_rng(7)
    beeld = rng.integers(10, 70, size=(560, 900, 3), dtype=np.uint8)
    if kist:
        venster = cv2.imread(str(MAP / f"{kist}.png"))
        beeld[120:120 + venster.shape[0], 200:200 + venster.shape[1]] = venster
    if inventaris:
        icoon = cv2.imread(str(MAP / f"{inventaris}.png"), cv2.IMREAD_UNCHANGED)
        vlak = beeld[400:432, 700:736].astype(np.float32)
        alfa = icoon[:, :, 3:] / 255
        beeld[400:432, 700:736] = (icoon[:, :, :3] * alfa + vlak * (1 - alfa)).astype(np.uint8)
    if schaal != 1.0:
        beeld = cv2.resize(beeld, None, fx=schaal, fy=schaal, interpolation=manier)
    return cv2.imencode(".png", beeld)[1].tobytes()


def namen(lezing: IcoonLezing, zeker: bool = True) -> list[str]:
    return [v.naam for v in (lezing.zeker() if zeker else lezing.vondsten)]


@pytest.mark.parametrize(("kist", "item"), [
    ("kist_flail", "Verac's flail"),                # Gemini zag hier niets
    ("kist_dharoks_helm", "Dharok's helm"),         # Gemini zag hier Ahrim's hood
    ("kist_donker_brassard", "Verac's brassard"),   # donkere helderheid, Gemini zag niets
    ("kist_vast_platelegs", "Dharok's platelegs"),  # vaste (oude) clientgrootte
])
def test_herkent_het_item_in_de_kist(iconen, kist, item):
    lezing = lees_iconen(scherm(kist), iconen)
    assert lezing.kist_gevonden
    assert namen(lezing) == [item]


def test_alleen_binnen_de_kist(iconen):
    """Spelers hebben vaak zelf Barrows-spullen bij zich: die tellen niet."""
    lezing = lees_iconen(scherm("kist_flail", inventaris="dharoks_helm"), iconen)
    assert namen(lezing, zeker=False) == ["Verac's flail"]


def test_geen_kist_geen_vondsten(iconen):
    lezing = lees_iconen(scherm(None, inventaris="dharoks_helm"), iconen)
    assert not lezing.kist_gevonden and not lezing.vondsten


def test_twee_keer_zo_groot(iconen):
    lezing = lees_iconen(scherm("kist_flail", schaal=2.0), iconen)
    assert lezing.kist_gevonden and abs(lezing.schaal - 2.0) < 0.1
    assert namen(lezing) == ["Verac's flail"]


def test_vreemde_schaal_is_hooguit_een_hint(iconen):
    """Bij vloeiend opschalen met een gebroken factor (telefoon) wint het juiste item, maar niet 'zeker'."""
    lezing = lees_iconen(scherm("kist_flail", schaal=1.37, manier=cv2.INTER_LINEAR), iconen)
    assert lezing.vondsten and lezing.vondsten[0].naam == "Verac's flail"


def test_kapot_plaatje_of_geen_iconen(iconen):
    assert lees_iconen(b"geen plaatje", iconen) == IcoonLezing(False)
    assert lees_iconen(scherm("kist_flail"), {"X": b"kapot"}) == IcoonLezing(False)


def test_zeker_en_json():
    v = IcoonVondst("Verac's flail", 0.997, 0.81, 500, 273)
    assert v.zeker and not IcoonVondst("A", 0.95, 0.05, 0, 0).zeker and not IcoonVondst("A", 0.8, 0.5, 0, 0).zeker
    data = lezing_json(IcoonLezing(True, 0.9412, 1.0, (v,)))
    assert data["vondsten"][0] == {"naam": "Verac's flail", "score": 0.997, "voorsprong": 0.81, "x": 500, "y": 273}
