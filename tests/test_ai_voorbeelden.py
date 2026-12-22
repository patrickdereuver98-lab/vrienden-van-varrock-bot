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
from src.services.gemini_writer import (
    FeitenAankondiging,
    GeminiWriter,
    herstel_emojis,
    met_opties,
    splits_opties,
    zonder_groepspings,
)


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
    def __init__(self, tekst="Tekst"):
        self.tekst = tekst
        self.inhoud: list = []
        self.config: list = []
        self.aio = SimpleNamespace(models=SimpleNamespace(generate_content=self._gen))

    async def _gen(self, model, contents, config):
        self.inhoud.append(contents)
        self.config.append(config)
        return SimpleNamespace(text=self.tekst)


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


VVV = "<:VVV:1081190829416263740>"


def test_hele_stapel_aankondigingen_gaat_onverkort_mee():
    nep = NepGemini()
    w = GeminiWriter(api_key=None, client=nep)
    w.voorbeelden = [v(tekst=f"Aankondiging nr{i}. " + "x" * 900 + f" slot{i}.") for i in range(45)]
    asyncio.run(w.schrijf_aankondiging(FeitenAankondiging("BOTW", "Zulrah", "zulrah")))
    assert all(f"nr{i}." in nep.inhoud[0] and f"slot{i}." in nep.inhoud[0] for i in range(45))
    assert nep.config[0].max_output_tokens == 900


def test_voorbeelden_samen_blijven_onder_de_grens():
    blok = tekst_blok([v(tekst=f"nr{i} " + "x" * 1800) for i in range(60)])
    assert len(blok) < 55_000 and "nr0 " in blok and "nr59 " not in blok


def test_server_emoji_kloppend_maken():
    lijst = [VVV, "<a:dans:1081190829416263741>"]
    assert herstel_emojis("Hoi <:VVV:999999999999999999>", lijst) == f"Hoi {VVV}"
    assert herstel_emojis("Hoi :vvv: 🎉 om 20:30:00", lijst) == f"Hoi {VVV} 🎉 om 20:30:00"
    assert herstel_emojis("<:dans:1081190829416263741>", lijst) == "<a:dans:1081190829416263741>"
    assert herstel_emojis(":VVV::VVV:", lijst) == VVV + VVV
    assert herstel_emojis("Weg <:onbekend:123456789012345678>", lijst) == "Weg "
    assert herstel_emojis("<:VVV:1>", []) == "<:VVV:1>"


def test_ai_pingt_nooit_iedereen_ook_al_staat_het_in_de_voorbeelden():
    assert zonder_groepspings("@everyone hoi <@&123> <@5>") == " hoi  <@5>"
    nep = NepGemini("@everyone Hoi Vrienden <:VVV:12> 🎉\n\nPak  je gear @here")
    w = GeminiWriter(api_key=None, client=nep)
    w.server_emojis = [VVV]
    tekst = asyncio.run(w.schrijf_aankondiging(FeitenAankondiging("BOTW", "Zulrah", "zulrah")))
    assert tekst == f"Hoi Vrienden {VVV} 🎉\n\nPak je gear"


def test_stemopties_komen_letterlijk_in_het_bericht():
    assert met_opties("Hoi!\n[[OPTIES]]\nTot dan!", "⚔️ Nex\n🔥 Zulrah", 1800) == "Hoi!\n\n⚔️ Nex\n🔥 Zulrah\n\nTot dan!"
    assert met_opties("Hoi!", "⚔️ Nex", 1800) == "Hoi!\n\n⚔️ Nex"  # plek vergeten: onderaan
    lang = met_opties("x" * 3000 + "\n[[OPTIES]]\n" + "y" * 100, "⚔️ Nex", 200)
    assert len(lang) <= 200 and "⚔️ Nex" in lang
    assert met_opties("Hoi [[OPTIES]]", "", 1900) == "Hoi"


def test_los_bericht_leert_van_alle_soorten_events():
    nep = NepGemini("Hoi!\n[[OPTIES]]\nStem!")
    w = GeminiWriter(api_key=None, client=nep)
    w.voorbeelden = [v(tekst="BOTW-voorbeeld", event_type="BOTW"), v(tekst="Algemeen voorbeeld"),
                     v(soort="99", tekst="Gz")]
    invoer = {"feiten": "Soort: Clanavond", "opties_tekst": "⚔️ Nex", "vaste_tekst": "Vast", "aanpassing": "korter"}
    tekst, ai = asyncio.run(w.schrijf_bericht(invoer, templates=[v(tekst="Sjabloon")], vorige="Oude versie"))
    assert ai and tekst == "Hoi!\n\n⚔️ Nex\n\nStem!"
    opdracht = nep.inhoud[0]
    for deel in ("Soort: Clanavond", "BOTW-voorbeeld", "Algemeen voorbeeld", "Sjabloon", "Oude versie", "korter"):
        assert deel in opdracht
    assert "Gz" not in opdracht and opdracht.index("Algemeen voorbeeld") < opdracht.index("BOTW-voorbeeld")
    assert asyncio.run(GeminiWriter(api_key=None).schrijf_bericht(invoer)) == ("Vast\n\n⚔️ Nex", False)


def test_herschrijven_zet_opties_niet_dubbel_en_houdt_aanvulling_van_staff():
    opties = "**Bosses**\n⚔️ Nex\n🔥 Zulrah"
    rest, blok = splits_opties("Hoi!\n\n**Bosses**\n⚔️ Nex (met masori)\n🔥 Zulrah\n\nTot dan", opties)
    assert blok == "**Bosses**\n⚔️ Nex (met masori)\n🔥 Zulrah"
    assert "Nex" not in rest and rest.count("[[OPTIES]]") == 1 and rest.startswith("Hoi!") and rest.endswith("Tot dan")
    assert splits_opties("Hoi!\n⚔️ Nex", opties)[1] == opties  # Zulrah is weg: volledige lijst terug
    assert splits_opties("Hoi!", opties) == ("Hoi!", opties)
    assert met_opties(f"Hoi!\n{opties}\n[[OPTIES]]\nTot dan", opties, 1800) == f"Hoi!\n\n{opties}\n\nTot dan"


def test_vaste_tekst_houdt_alle_opties():
    invoer = {"feiten": "x", "opties_tekst": "⚔️ Nex\n🔥 Zulrah", "vaste_tekst": "x" * 3000 + "\n\n⚔️ Nex\n🔥 Zulrah"}
    tekst, ai = asyncio.run(GeminiWriter(api_key=None).schrijf_bericht(invoer))
    assert not ai and len(tekst) <= 1800 and tekst.endswith("⚔️ Nex\n🔥 Zulrah")


def test_poll_is_geen_voorbeeld_voor_aankondiging():
    lijst = [v(tekst="Stem!", situatie="poll: Clanavond"), v(tekst="Extra", situatie="los bericht: Mededeling"),
             v(tekst="Zo")]
    assert [x.tekst for x in kies(lijst, "aankondiging", "BOTW")] == ["Zo"]
    assert len(kies(lijst, "aankondiging", None, alle_types=True)) == 3
