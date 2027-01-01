"""PvM-bingo: engine (beslissen, teams, voortgang), kaarttekening en de verwerking van een screenshot."""

import io
import json
from datetime import datetime, timezone

import pytest
from PIL import Image

from src.services.bingo_engine import (
    AFGEKEURD,
    GOEDGEKEURD,
    TWIJFEL,
    AiLezing,
    Bijdrage,
    Eis,
    Item,
    Team,
    TegelStand,
    Vakje,
    beslis,
    bijdragen,
    bingo_prompt,
    eis_uit_json,
    kaart_lees_prompt,
    kan_op_kaart_staan,
    kies_team,
    lees_ai_antwoord,
    lees_kaart_antwoord,
    lijnen,
    normaliseer,
    ranglijst,
    tegel_stand,
    tegel_standen,
    voortgang,
    zoek_vakje,
)
from src.services.bingo_kaart import KaartInfo, teken_kaart
from src.services.bingo_service import BingoService, BingoStaat
from src.services.wiki_iconen import wiki_bestandsnaam

VAKJES = [
    Vakje("a", 0, "Twisted bow", ("tbow",)),
    Vakje("b", 1, "Tanzanite fang"),
    Vakje("c", 2, "Dragon warhammer", ("dwh",)),
    Vakje("d", 3, "Bow of faerdhinen", ("bofa",)),
]


def lezing(vakje=1, item="Twisted bow", zekerheid=0.95, geen_drop=False):
    return AiLezing(vakje=vakje, item=item, zekerheid=zekerheid, uitleg="Chatbericht met de drop.", geen_drop=geen_drop)


# ---------------------------------------------------------------------------- tekst
def test_normaliseer():
    assert normaliseer("  Tanzanite Fang! ") == "tanzanite fang"
    assert normaliseer("Vet'ion jr.") == "vetion jr"


@pytest.mark.parametrize("item,verwacht", [
    ("Twisted bow", "a"), ("twisted BOW", "a"), ("tbow", "a"), ("DWH", "c"),
    ("Valuable drop: Tanzanite fang (5,000,000 coins)", "b"), ("bofa", "d"),
])
def test_zoek_vakje(item, verwacht):
    assert zoek_vakje(item, VAKJES).id == verwacht


@pytest.mark.parametrize("item", ["", "bow", "Abyssal whip"])
def test_zoek_vakje_niets(item):
    assert zoek_vakje(item, VAKJES) is None


# ---------------------------------------------------------------------------- AI-antwoord
def test_lees_ai_antwoord():
    tekst = '```json\n{"vakje": "2", "item": "Tanzanite fang", "zekerheid": 0.9, "uitleg": "x"}\n```'
    assert lees_ai_antwoord(tekst) == AiLezing(2, "Tanzanite fang", 0.9, "x", False, 1)
    assert lees_ai_antwoord('{"vakje": 1, "aantal": "3"}').aantal == 3


@pytest.mark.parametrize("tekst", [None, "", "geen json", "{kapot", "[1, 2]"])
def test_lees_ai_antwoord_ongeldig(tekst):
    assert lees_ai_antwoord(tekst) is None


def test_lees_ai_antwoord_klemt_zekerheid_en_vakje():
    uit = lees_ai_antwoord('{"vakje": true, "zekerheid": 7, "geen_drop": "ja"}')
    assert uit.vakje is None and uit.zekerheid == 1.0 and uit.geen_drop is False


def test_prompt_noemt_alle_vakjes_genummerd():
    p = bingo_prompt(VAKJES)
    assert "1. Twisted bow (ook: tbow)" in p and "4. Bow of faerdhinen" in p and "JSON" in p


# ---------------------------------------------------------------------------- beslissen
def test_beslis_goedgekeurd_als_alles_klopt():
    b = beslis(lezing(), VAKJES, {})
    assert (b.status, b.vakje_id) == (GOEDGEKEURD, "a")


def test_beslis_zonder_lezing_is_twijfel():
    assert beslis(None, VAKJES, {}).status == TWIJFEL


def test_beslis_lage_zekerheid_is_twijfel():
    b = beslis(lezing(zekerheid=0.5), VAKJES, {})
    assert (b.status, b.vakje_id) == (TWIJFEL, "a") and "50%" in b.reden


def test_beslis_tegenstrijdig_is_twijfel():
    b = beslis(lezing(vakje=3, item="Twisted bow"), VAKJES, {})
    assert b.status == TWIJFEL and "Dragon warhammer" in b.reden


def test_beslis_item_zonder_gekozen_tegel_is_twijfel():
    assert beslis(lezing(vakje=None, item="tbow"), VAKJES, {}).status == TWIJFEL
    assert beslis(lezing(item=""), VAKJES, {}).status == TWIJFEL  # tegel gekozen, maar geen item genoemd


def test_beslis_item_niet_op_de_kaart_is_gewoon_afgekeurd():
    for lees in (lezing(vakje=None, item="Abyssal whip"), lezing(vakje=99, item="Abyssal whip"),
                 lezing(vakje=None, item="Abyssal whip", zekerheid=0.6)):
        b = beslis(lees, VAKJES, {"a": [Bijdrage(None)]})
        assert (b.status, b.vakje_id, b.reden) == (AFGEKEURD, None, "Abyssal whip staat niet op de bingokaart.")


def test_beslis_onleesbaar_of_tegenstrijdig_blijft_twijfel():
    # Amper te lezen, of de AI noemt een tegel van de kaart met een ander item: dan kijkt staff.
    assert beslis(lezing(vakje=None, item="Abyssal whip", zekerheid=0.3), VAKJES, {}).status == TWIJFEL
    assert beslis(lezing(item="Abyssal whip"), VAKJES, {}).status == TWIJFEL


def test_beslis_bijna_goede_naam_wordt_niet_automatisch_afgekeurd():
    b = beslis(lezing(vakje=3, item="Dragon warhamer"), VAKJES, {})
    assert b.status == TWIJFEL
    dubbel = [Vakje("x", 0, "Twisted bow"), Vakje("y", 1, "Bows", eis=_eis([["Twisted bow", "Dark bow"]]))]
    assert beslis(lezing(vakje=None, item="Twisted bow"), dubbel, {}).status == TWIJFEL  # staat op twee tegels
    assert not kan_op_kaart_staan("Dragon pickaxe", [Vakje("z", 0, "Dragon axe")])


def test_beslis_al_af_is_afgekeurd():
    b = beslis(lezing(), VAKJES, {"a": [Bijdrage(None)]})
    assert (b.status, b.vakje_id) == (AFGEKEURD, "a")


def test_beslis_geen_drop():
    assert beslis(lezing(vakje=None, item="", geen_drop=True), VAKJES, {}).status == AFGEKEURD
    assert beslis(lezing(vakje=None, item="", geen_drop=True, zekerheid=0.4), VAKJES, {}).status == TWIJFEL


def test_beslis_handmatige_modus():
    assert beslis(lezing(), VAKJES, {}, automatisch=False).status == TWIJFEL


# ---------------------------------------------------------------------------- teams
TEAMS = [Team("t1", "Rood", "111", ("1",)), Team("t2", "Blauw", "222")]


def test_kies_team():
    assert kies_team(TEAMS, "1", []).id == "t1"           # ledenlijst
    assert kies_team(TEAMS, "9", ["222"]).id == "t2"      # rol
    assert kies_team(TEAMS, "9", ["111", "222"]) is None  # twee rollen: onduidelijk
    assert kies_team(TEAMS, "9", []) is None
    assert kies_team([Team("t", "Clan")], "9", []).id == "t"  # één team = iedereen


# ---------------------------------------------------------------------------- voortgang
def test_lijnen_en_voortgang():
    assert len(lijnen(5)) == 12
    v = voortgang(3, {0, 1, 2, 4, 8})
    assert (v.vakjes, v.totaal, v.lijnen, v.vol) == (5, 9, 2, False)  # bovenste rij + diagonaal
    assert voortgang(3, set(range(9))).vol and voortgang(3, set(range(9))).lijnen == 8
    assert "1 lijn" in voortgang(3, {0, 1, 2}).tekst()


def test_bijdragen_en_ranglijst():
    inz = [
        {"team_id": "t1", "vakje_id": "a", "status": GOEDGEKEURD, "naam": "Piet", "created_at": "2"},
        {"team_id": "t1", "vakje_id": "a", "status": GOEDGEKEURD, "naam": "Jan", "created_at": "1"},
        {"team_id": "t1", "vakje_id": "b", "status": TWIJFEL, "created_at": "3"},
        {"team_id": "t2", "vakje_id": "b", "status": GOEDGEKEURD, "created_at": "4"},
        {"team_id": "t2", "vakje_id": "c", "status": GOEDGEKEURD, "created_at": "5"},
    ]
    assert [b.naam for b in bijdragen(inz, "t1")["a"]] == ["Jan", "Piet"] and set(bijdragen(inz, "t1")) == {"a"}
    standen = tegel_standen(VAKJES, inz, "t1")
    assert standen["a"].af and standen["a"].door == ("Jan", "Piet") and not standen["b"].af
    stand = ranglijst(2, TEAMS, VAKJES, inz)
    assert [t.naam for t, _ in stand] == ["Blauw", "Rood"]


# ---------------------------------------------------------------------------- tegels met een eis
def _eis(*sets, aantal=1):
    """_eis([["A", "B"], ["C"]]) = één set met onderdelen (A of B) + C."""
    return Eis(tuple(tuple(tuple(Item(n) for n in o) for o in s) for s in sets), aantal)


MASK = Vakje("m", 0, "Black mask", eis=_eis([["Black mask"]], aantal=3))
OF = Vakje("o", 1, "Dragon axe of dagger", eis=_eis([["Dragon axe", "Dragon dagger"]]))
PLUS = Vakje("p", 2, "Ringen", eis=_eis([["Berserker ring"], ["Archers ring"]]))
SETS = Vakje("s", 3, "Any Set", eis=_eis([["Ahrim's hood"], ["Ahrim's robetop"]],
                                          [["Dharok's helm"], ["Dharok's platebody"], ["Dharok's platelegs"]]))
EISEN = [MASK, OF, PLUS, SETS]


def test_tegel_stand_aantal_of_plus_en_sets():
    assert tegel_stand(MASK.vereist, [Bijdrage("Black mask", 2)]) == TegelStand(2, 3, False)
    assert tegel_stand(MASK.vereist, [Bijdrage("black mask", 2, "Jan"), Bijdrage("Black mask", 5, "Piet")]).af
    assert tegel_stand(OF.vereist, [Bijdrage("Dragon dagger")]).af
    assert tegel_stand(PLUS.vereist, [Bijdrage("Berserker ring"), Bijdrage("Berserker ring")]).tekst() == "1/2"
    assert tegel_stand(PLUS.vereist, [Bijdrage("Berserker ring"), Bijdrage("Archers ring")]).af
    # Any Set: de set die het verst is telt; bij gelijke stand de kleinste set.
    assert tegel_stand(SETS.vereist, []).tekst() == "0/2"
    assert tegel_stand(SETS.vereist, [Bijdrage("Dharok's helm"), Bijdrage("Dharok's platebody")]).tekst() == "2/3"
    assert tegel_stand(SETS.vereist, [Bijdrage("Ahrim's hood"), Bijdrage("Ahrim's robetop")]).af
    assert tegel_stand(SETS.vereist, [Bijdrage(None, 1, "staff")]).af  # staff vinkt de hele tegel af


def test_eis_uit_json_en_tekst():
    eis = eis_uit_json({"aantal": 3, "sets": [[[{"naam": "Black mask", "aliassen": ["bm"]}, {"naam": ""}]]]})
    assert eis == Eis(((( Item("Black mask", ("bm",)),),),), 3) and eis.tekst() == "3x Black mask"
    assert eis_uit_json(None) is None and eis_uit_json({"sets": [[[]]]}) is None
    assert eis_uit_json({"sets": [[[{"naam": "A"}]]], "aantal": "veel"}).aantal == 1
    assert SETS.vereist.tekst() == ("Ahrim's hood + Ahrim's robetop ; "
                                    "Dharok's helm + Dharok's platebody + Dharok's platelegs")


def test_beslis_telt_deel_van_een_tegel():
    b = beslis(lezing(vakje=1, item="Black mask"), EISEN, {})
    assert (b.status, b.vakje_id, b.item, b.aantal) == (GOEDGEKEURD, "m", "Black mask", 1)
    # Een tweede keer dezelfde ring helpt niet: afgekeurd met uitleg.
    b = beslis(lezing(vakje=3, item="Berserker ring"), EISEN, {"p": [Bijdrage("Berserker ring")]})
    assert b.status == AFGEKEURD and "1/2" in b.reden
    b = beslis(lezing(vakje=3, item="Archers ring"), EISEN, {"p": [Bijdrage("Berserker ring")]})
    assert b.status == GOEDGEKEURD
    # Item hoort niet bij de gekozen tegel maar wel bij een andere: twijfel.
    assert beslis(lezing(vakje=2, item="Black mask"), EISEN, {}).status == TWIJFEL
    # Aantal uit de drop telt mee.
    assert beslis(AiLezing(1, "Black mask", 0.9, "", aantal=3), EISEN, {}).aantal == 3


def test_prompt_noemt_eisen():
    p = bingo_prompt(EISEN)
    assert "1. Black mask: 3x Black mask" in p and "2. Dragon axe of dagger: Dragon axe / Dragon dagger" in p
    assert '"aantal"' in p


def test_kaart_lezen():
    assert "5 bij 5" in kaart_lees_prompt(5, True) and "BINGO" in kaart_lees_prompt(5, True)
    antwoord = json.dumps({"tegels": [
        {"nummer": 1, "titel": "", "eis": "Dragon warhammer", "zekerheid": 0.9},
        {"nummer": 2, "titel": "Any: Set", "eis": "A + B # x", "zekerheid": 0.4},
        {"nummer": 9, "eis": "buiten de kaart"},
    ]})
    regels, twijfel = lees_kaart_antwoord(antwoord, 2)
    assert regels == ["1. Dragon warhammer", "2. Any Set: A + B x  # controleren", "3. ?  # niet gelezen",
                      "4. ?  # niet gelezen"]
    assert twijfel == 3
    assert lees_kaart_antwoord("onzin", 2) == ([], 0)


# ---------------------------------------------------------------------------- kaart
def _png(kleur=(255, 0, 0)):
    uit = io.BytesIO()
    Image.new("RGBA", (24, 24), kleur).save(uit, format="PNG")
    return uit.getvalue()


def test_teken_kaart_geeft_png_met_juiste_maat():
    standen = {0: TegelStand(1, 1, True, ("Jan",)), 1: TegelStand(2, 3, False)}
    info = KaartInfo("Winterbingo", "Rood", 2, VAKJES, standen, voortgang(2, {0}))
    png = teken_kaart(info, {1: _png(), 2: b"geen afbeelding"})
    img = Image.open(io.BytesIO(png))
    assert img.format == "PNG" and img.width == 10 + 2 * 180


def test_teken_kaart_op_achtergrond():
    uit = io.BytesIO()
    Image.new("RGB", (550, 690), (220, 205, 170)).save(uit, format="PNG")
    standen = {0: TegelStand(1, 1, True, ("Jan",)), 3: TegelStand(2, 3, False)}
    info = KaartInfo("Winterbingo", "Rood", 2, VAKJES, standen, voortgang(2, {0}), kop=True)
    img = Image.open(io.BytesIO(teken_kaart(info, None, uit.getvalue())))
    assert img.width == 900 and img.height > 1000
    # Kapot plaatje: gewone kaart.
    assert Image.open(io.BytesIO(teken_kaart(info, None, b"kapot"))).width == 10 + 2 * 180


def test_wiki_bestandsnaam():
    assert wiki_bestandsnaam(" twisted  bow ") == "Twisted_bow.png"
    assert wiki_bestandsnaam("") == ""


# ---------------------------------------------------------------------------- service
class NepRepo:
    def __init__(self):
        self.inzendingen: dict[str, dict] = {}
        self.uploads: list[str] = []

    async def bingo_details(self, _bingo_id):
        return ([{"id": v.id, "positie": v.positie, "naam": v.naam, "aliassen": list(v.aliassen)} for v in VAKJES],
                [{"id": "t1", "naam": "Clan", "rol_id": None, "leden": []}], [])

    async def maak_inzending(self, velden):
        if any(i["hash"] == velden["hash"] for i in self.inzendingen.values()):
            return None
        rij = {"id": f"i{len(self.inzendingen) + 1}", **velden}
        self.inzendingen[rij["id"]] = rij
        return rij

    async def lid_op_discord(self, discord_id):
        return {"id": "m5", "member_accounts": [{"rsn": "Jan"}, {"rsn": "Jan_alt"}]} if discord_id == "5" else None

    async def upload_screenshot(self, pad, _data, _mime):
        self.uploads.append(pad)
        return True

    async def werk_inzending_bij(self, inzending_id, velden):
        self.inzendingen[inzending_id].update(velden)


class NepGemini:
    def __init__(self, antwoord):
        self.antwoord = antwoord
        self.opdrachten = []

    async def lees_afbeelding(self, functie, data, mime, opdracht, max_tokens=400):
        self.opdrachten.append(opdracht)
        return self.antwoord


async def _verwerk(service, staat, data=b"png-bytes"):
    return await service.verwerk(staat, data=data, mime="image/png", discord_id="5", naam="Jan", rol_ids=[],
                                 channel_id="10", message_id="20")


async def test_service_vinkt_af_en_weigert_dubbele_screenshot():
    repo = NepRepo()
    antwoord = json.dumps({"vakje": 2, "item": "Tanzanite fang", "zekerheid": 0.92, "uitleg": "Valuable drop."})
    service = BingoService(repo, NepGemini(antwoord))
    staat = await service.staat({"id": "b1", "titel": "Test", "grootte": 2, "drempel": 0.8})
    u = await _verwerk(service, staat)
    assert (u.soort, u.vakje.naam, u.team.naam) == (GOEDGEKEURD, "Tanzanite fang", "Clan")
    rij = repo.inzendingen["i1"]
    assert rij["status"] == GOEDGEKEURD and rij["beoordeeld_door"] == "AI" and rij["bestand"] == "b1/i1.png"
    assert staat.voortgang("t1").vakjes == 1
    assert (await _verwerk(service, staat)).soort == "dubbel"
    # Zelfde vakje, andere screenshot: al af.
    assert (await _verwerk(service, staat, b"andere")).soort == AFGEKEURD
    png = await service.kaart(staat, staat.teams[0])
    assert png.startswith(b"\x89PNG")


async def test_service_zonder_ai_gaat_naar_staff():
    repo = NepRepo()
    service = BingoService(repo, NepGemini(None))
    staat = await service.staat({"id": "b1", "titel": "Test", "grootte": 2})
    u = await _verwerk(service, staat)
    assert u.soort == TWIJFEL and repo.inzendingen["i1"].get("beoordeeld_door") is None


async def test_service_zonder_team():
    staat = BingoStaat({"id": "b1", "grootte": 2}, VAKJES, TEAMS)
    u = await _verwerk(BingoService(NepRepo(), NepGemini(None)), staat)
    assert u.soort == "geen_team"


async def test_service_leest_kaartplaatje_als_voorstel():
    class Repo(NepRepo):
        voorstel = None

        async def download_bestand(self, _pad):
            return b"\x89PNG..."

        async def zet_bingo_voorstel(self, _id, tekst):
            self.voorstel = tekst

    repo = Repo()
    antwoord = json.dumps({"tegels": [{"nummer": n, "eis": f"Item {n}", "zekerheid": 0.9} for n in range(1, 5)]})
    service = BingoService(repo, NepGemini(antwoord))
    regels, twijfel = await service.lees_kaart({"id": "b1", "grootte": 2, "achtergrond": "b1/kaart.png"})
    assert twijfel == 0 and repo.voorstel.splitlines()[0] == "1. Item 1"
    with pytest.raises(RuntimeError):
        await BingoService(Repo(), NepGemini(antwoord)).lees_kaart({"id": "b1", "grootte": 2})


# ---------------------------------------------------------------------------
# Limiet per lid per dag
# ---------------------------------------------------------------------------

def test_dagstart_is_nederlandse_middernacht_in_utc():
    from datetime import datetime, timezone

    from src.services.bingo_engine import dagstart
    nu = datetime(2026, 12, 18, 13, 0, tzinfo=timezone.utc)
    assert dagstart(nu) == datetime(2026, 12, 17, 23, 0, tzinfo=timezone.utc)  # wintertijd
    zomer = datetime(2026, 7, 1, 0, 30, tzinfo=timezone.utc)  # 02:30 in Amsterdam
    assert dagstart(zomer) == datetime(2026, 6, 30, 22, 0, tzinfo=timezone.utc)


def test_limiet_tekst():
    from src.services.bingo_engine import limiet_tekst
    assert limiet_tekst(29, 30) is None
    assert "30 screenshots" in limiet_tekst(30, 30)
    assert limiet_tekst(500, 0) is None  # 0 = geen grens


class TelRepo(NepRepo):
    def __init__(self, aantal):
        super().__init__()
        self.aantal = aantal

    async def aantal_inzendingen(self, _bingo_id, discord_id, sinds):
        assert discord_id == "5" and sinds
        return self.aantal


async def _verwerk_met_limiet(repo, gemini):
    service = BingoService(repo, gemini)
    staat = await service.staat({"id": "b1", "titel": "Test", "grootte": 2})
    return await service.verwerk(staat, data=b"x", mime="image/png", discord_id="5", naam="Jan", rol_ids=[],
                                 channel_id="10", message_id="20", max_per_dag=30)


async def test_verwerk_weigert_boven_de_limiet_zonder_ai():
    repo, gemini = TelRepo(30), NepGemini(None)
    u = await _verwerk_met_limiet(repo, gemini)
    assert u.soort == "limiet"
    assert gemini.opdrachten == [] and repo.inzendingen == {}


async def test_verwerk_onder_de_limiet_gaat_gewoon_door():
    repo, gemini = TelRepo(29), NepGemini(None)
    u = await _verwerk_met_limiet(repo, gemini)
    assert u.soort == TWIJFEL and len(gemini.opdrachten) == 1


def test_team_suggesties_begin_eerst():
    from src.services.bingo_engine import team_suggesties

    namen = ["Team Blauw", "Rood", "Team Rood", "Groen"]
    assert team_suggesties(namen, "ro") == ["Rood", "Team Rood", "Groen"]
    assert team_suggesties(namen, "") == namen


async def test_inleverkanaal_bepaalt_het_team():
    antwoord = json.dumps({"vakje": 1, "item": "Twisted bow", "zekerheid": 0.95})
    staat = BingoStaat({"id": "b1", "grootte": 2}, VAKJES, TEAMS)
    u = await BingoService(NepRepo(), NepGemini(antwoord)).verwerk(
        staat, data=b"x", mime="image/png", discord_id="1", naam="Staff", rol_ids=[], channel_id="10",
        message_id="20", team=TEAMS[1])
    assert u.soort == GOEDGEKEURD and u.team.id == "t2"  # lid 1 zit in Rood, het kanaal is van Blauw


def test_lees_ai_antwoord_geen_item_is_leeg():
    assert lees_ai_antwoord('{"vakje": null, "item": "Onbekend"}').item == ""
    assert lees_ai_antwoord('{"vakje": null, "item": null}').item == ""


# ---------------------------------------------------------------------------- van een ander / te oud
def _drop(**extra):
    return lees_ai_antwoord(json.dumps({"vakje": 1, "item": "Twisted bow", "zekerheid": 0.95, **extra}))


def test_drop_van_een_ander_is_twijfel():
    def kijk(lid_rsns=("jan", "jan alt"), **extra):
        return beslis(_drop(**extra), VAKJES, {}, lid_rsns=lid_rsns)
    b = kijk(rsn="Piet")
    assert b.status == TWIJFEL and "Piet" in b.reden and b.vakje_id == VAKJES[0].id
    assert kijk(rsn="Jan").status == kijk(rsn="jan_ALT").status == GOEDGEKEURD
    # Geen naam in beeld, of een lid zonder koppeling: niets aan te merken.
    assert kijk().status == kijk(rsn="onbekend").status == GOEDGEKEURD
    assert kijk(lid_rsns=(), rsn="Piet").status == GOEDGEKEURD


def test_drop_van_voor_de_bingo_is_twijfel():
    start = datetime(2026, 12, 20, 23, 30, tzinfo=timezone.utc)

    def kijk(datum):
        return beslis(_drop(datum=datum), VAKJES, {}, gestart_op=start)
    assert kijk("2026-12-19").status == TWIJFEL and "19-12-2026" in kijk("2026-12-19").reden
    assert kijk("2026-12-20").status == kijk("").status == kijk("gisteren").status == GOEDGEKEURD


async def test_service_kijkt_van_wie_de_drop_is():
    repo = NepRepo()
    antwoord = json.dumps({"vakje": 2, "item": "Tanzanite fang", "zekerheid": 0.92, "rsn": "Piet"})
    service = BingoService(repo, NepGemini(antwoord))
    staat = await service.staat({"id": "b1", "grootte": 2, "gestart_op": "2026-12-20T19:00:00+00:00"})
    assert (await _verwerk(service, staat)).soort == TWIJFEL
    assert repo.inzendingen["i1"]["ai"]["rsn"] == "Piet"
