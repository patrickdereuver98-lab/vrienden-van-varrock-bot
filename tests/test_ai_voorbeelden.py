"""AI-voorbeelden: few-shot uit eigen templates en lessen van staff."""

import asyncio
from types import SimpleNamespace

from src.services.ai_voorbeelden import (
    Voorbeeld,
    blok_voor,
    herkenning_blok,
    kies,
    tekst_blok,
    voorbeeld_uit_rij,
)
from src.services.gemini_writer import FeitenAankondiging, GeminiWriter


def v(soort="aankondiging", tekst="t", event_type=None, created_at="2026-12-01", **kw):
    return Voorbeeld(soort=soort, tekst=tekst, event_type=event_type, created_at=created_at, **kw)


def test_eigen_type_eerst_dan_algemeen_nooit_ander_type():
    lijst = [v(tekst="algemeen nieuw", created_at="2026-12-10"), v(tekst="botw oud", event_type="BOTW"),
             v(tekst="sotw", event_type="SOTW"), v(tekst="botw nieuw", event_type="BOTW", created_at="2026-12-09"),
             v(soort="uitslag", tekst="andere soort")]
    assert [x.tekst for x in kies(lijst, "aankondiging", "BOTW")] == ["botw nieuw", "botw oud", "algemeen nieuw"]
    assert [x.tekst for x in kies(lijst, "aankondiging", None)] == ["algemeen nieuw"]
    assert len(kies([v()] * 9, "aankondiging", maximum=5)) == 5


def test_rij_omzetten_slaat_leeg_en_inactief_over():
    assert voorbeeld_uit_rij({"soort": "99", "tekst": "  ", "actief": True}) is None
    assert voorbeeld_uit_rij({"soort": "99", "tekst": "Gz", "actief": False}) is None
    r = voorbeeld_uit_rij({"soort": "99", "tekst": " Gz ", "situatie": "", "event_type": None})
    assert r == Voorbeeld(soort="99", tekst="Gz")


def test_blokken():
    assert tekst_blok([]) is None and herkenning_blok([]) is None
    blok = tekst_blok([v(tekst="Hallo Vrienden!", situatie="grappig")])
    assert "Hallo Vrienden!" in blok and "wens: grappig" in blok and "niet letterlijk" in blok
    les = herkenning_blok([v(soort="drop_event", tekst="Wapen-iconen in de kist tellen", oordeel="goed"),
                           v(soort="drop_event", tekst="Geen overlay", oordeel="fout", situatie="mobiel")])
    assert "Wél goed:" in les and "Níet goed: Situatie: mobiel." in les
    assert blok_voor([v(soort="bingo", tekst="x", oordeel="goed")], "bingo").startswith("Lessen")
    assert blok_voor([], "aankondiging") is None


class NepGemini:
    def __init__(self):
        self.inhoud: list = []
        self.aio = SimpleNamespace(models=SimpleNamespace(generate_content=self._gen))

    async def _gen(self, model, contents, config):
        self.inhoud.append(contents)
        return SimpleNamespace(text="Tekst")


def test_writer_zet_voorbeelden_en_lessen_in_de_opdracht():
    nep = NepGemini()
    w = GeminiWriter(api_key=None, client=nep)
    w.voorbeelden = [v(tekst="Onze BOTW-stijl", event_type="BOTW"), v(tekst="SOTW-stijl", event_type="SOTW"),
                     v(soort="drop_event", tekst="Kist-iconen tellen", oordeel="goed", event_type="DROP")]
    asyncio.run(w.schrijf_aankondiging(FeitenAankondiging("BOTW", "Zulrah", "zulrah")))
    assert "Onze BOTW-stijl" in nep.inhoud[0] and "SOTW-stijl" not in nep.inhoud[0]
    asyncio.run(w.lees_afbeelding("drop_event", b"x", "image/png", "Lees dit.", event_type="DROP"))
    assert "Kist-iconen tellen" in nep.inhoud[1][1]
    asyncio.run(w.lees_afbeelding("bingo_kaart", b"x", "image/png", "Lees dit."))
    assert nep.inhoud[2][1] == "Lees dit."
