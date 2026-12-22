import asyncio
from types import SimpleNamespace

import discord
import pytest

from src.cogs.polls import Polls
from src.services.polls import (
    CIJFERS,
    UITSLAG_KOP,
    Optie,
    PollFout,
    bepaal_uitslag,
    emoji_sleutel,
    is_emoji,
    met_uitslag,
    opties_uit,
    parse_poll,
    poll_tekst,
    tel_stemmen,
    uitslag_regel,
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


# ---------------------------------------------------------------------- uitslag stemevent
WT = "<:wintertodt:1340317720406655037>"


def test_uitslag_een_winnaar():
    opties = [Optie(WT, "Wintertodt"), Optie("⚔️", "Barbarian Assault")]
    u = bepaal_uitslag(opties, {WT: 7, "⚔️": 3})
    assert u.totaal == 10 and u.hoogste == 7 and u.winnaars == [opties[0]]
    assert uitslag_regel(u) == f"{UITSLAG_KOP}\n{WT} Wintertodt wint met 7 stemmen."


def test_uitslag_gelijkspel_in_volgorde_van_bericht():
    opties = [Optie("⚔️", "BA"), Optie("🏰", "Castle Wars"), Optie(WT, "Wintertodt")]
    u = bepaal_uitslag(opties, {WT: 1, "⚔️": 1, "🏰": 0})
    assert [o.label for o in u.winnaars] == ["BA", "Wintertodt"]
    assert uitslag_regel(u).endswith("Gelijkspel: ⚔️ BA en " + WT + " Wintertodt hebben elk 1 stem.")


def test_uitslag_zonder_stemmen_geeft_fout():
    with pytest.raises(PollFout):
        uitslag_regel(bepaal_uitslag([Optie("⚔️", "BA")], {}))


def test_met_uitslag_vervangt_eerdere_uitslag():
    eerste = met_uitslag("Stem maar!", f"{UITSLAG_KOP}\nA wint.")
    tweede = met_uitslag(eerste, f"{UITSLAG_KOP}\nB wint.")
    assert tweede == f"Stem maar!\n\n{UITSLAG_KOP}\nB wint."
    with pytest.raises(PollFout):
        met_uitslag("x" * 1990, f"{UITSLAG_KOP}\nA wint.")


def test_opties_uit_opgeslagen_of_alleen_reacties():
    assert opties_uit([{"emoji": "⚔️", "naam": "BA", "groep": "Minigames"}], ["⚔️"]) == [Optie("⚔️", "BA")]
    assert opties_uit(None, ["⚔️", "🏰"]) == [Optie("⚔️", ""), Optie("🏰", "")]


def test_gewone_emoji_ook_cijfers_en_samengestelde():
    from src.services.polls import is_emoji
    for e in ["1️⃣", "🔟", "🇳🇱", "🏴‍☠️", "👨‍👩‍👧‍👦", "👍🏽", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "⚔️", "✅", "⭐", "ℹ️"]:
        assert is_emoji(e), e
    for e in ["1", "!!!", "—", "...", "", "ja"]:
        assert not is_emoji(e), e


def test_verwijderd_stembericht_wordt_afgesloten():
    opslag: dict = {}

    class Repo:
        async def verzonden_bericht(self, _id):
            return {"channel_id": "1", "message_id": "2", "reacties": ["1️⃣"]}

        async def werk_verzonden_bericht_bij(self, _id, velden):
            opslag.update(velden)

    class Kanaal:
        async def fetch_message(self, _id):
            raise discord.NotFound(SimpleNamespace(status=404, reason="Not Found"), "weg")

    cog = Polls.__new__(Polls)
    cog.bot = SimpleNamespace(repo=Repo(), get_channel=lambda _id: Kanaal())
    with pytest.raises(RuntimeError, match="afgesloten"):
        asyncio.run(cog.tel("x"))
    assert opslag["afgesloten_op"]
