from src.services.ai_voorbeelden import nieuwe_aankondigingen


def test_alleen_nieuwe_lange_berichten():
    lang = "Vrienden, zaterdag gaan we samen Zulrah doen. " * 4
    assert nieuwe_aankondigingen([lang, "kort", lang.upper(), "x" * 2000], []) == [lang.strip()]
    assert nieuwe_aankondigingen([lang], [lang]) == []
