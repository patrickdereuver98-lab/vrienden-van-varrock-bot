import pytest

from src.services.polls import (
    CIJFERS,
    Optie,
    PollFout,
    emoji_sleutel,
    is_emoji,
    parse_poll,
    poll_tekst,
    tel_stemmen,
    variabelen,
    vul_in,
)


def test_parse_poll_met_cijfers_en_eigen_emoji():
    vraag, opties = parse_poll("Wat doen we? | Wintertodt | <:zalcano:1340318113887158272> Zalcano | ⚔️ BA")
    assert vraag == "Wat doen we?"
    assert opties == [Optie(CIJFERS[0], "Wintertodt"), Optie("<:zalcano:1340318113887158272>", "Zalcano"),
                      Optie("⚔️", "BA")]


@pytest.mark.parametrize("tekst", ["", "Alleen een vraag", "Vraag | een optie"])
def test_parse_poll_te_weinig(tekst):
    with pytest.raises(PollFout):
        parse_poll(tekst)


def test_parse_poll_dubbele_emoji():
    with pytest.raises(PollFout, match="dezelfde emoji"):
        parse_poll("V | ⚔️ a | ⚔️ b")


def test_is_emoji():
    assert is_emoji("<:VVV:1081190829416263740>")
    assert is_emoji("<a:dans:1081190829416263740>")
    assert is_emoji("✅") and is_emoji("⚔️")
    assert not is_emoji("abc") and not is_emoji("") and not is_emoji("<:x:12>")


def test_variabelen_en_invullen():
    inhoud = "- [Dag] + [Tijd]\n- In [World] op [Dag]"
    assert variabelen(inhoud) == ["Dag", "Tijd", "World"]
    assert vul_in(inhoud, {"Dag": "zaterdag", "Tijd": "20:00"}) == "- zaterdag + 20:00\n- In [World] op zaterdag"


def test_tel_stemmen_zonder_bot():
    assert tel_stemmen(["✅", "❌"], {"✅": 4, "❌": 1}, {"✅", "❌"}) == {"✅": 3, "❌": 0}
    assert tel_stemmen(["✅"], {}, set()) == {"✅": 0}


def test_emoji_sleutel():
    assert emoji_sleutel("<:zalcano:1340318113887158272>") == "1340318113887158272"
    assert emoji_sleutel("⚔️") == emoji_sleutel("⚔")


def test_poll_tekst():
    tekst = poll_tekst("Vraag", [Optie("1️⃣", "A")])
    assert tekst.startswith("📊 **Vraag**") and "1️⃣ A" in tekst
