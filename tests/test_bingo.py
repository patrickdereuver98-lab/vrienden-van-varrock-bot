"""PvM-bingo: engine (beslissen, teams, voortgang), kaarttekening en de verwerking van een screenshot."""

import io
import json

import pytest
from PIL import Image

from src.services.bingo_engine import (
    AFGEKEURD,
    GOEDGEKEURD,
    TWIJFEL,
    AiLezing,
    Team,
    Vakje,
    afgevinkt,
    beslis,
    bingo_prompt,
    kies_team,
    lees_ai_antwoord,
    lijnen,
    normaliseer,
    ranglijst,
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
    assert lees_ai_antwoord(tekst) == AiLezing(2, "Tanzanite fang", 0.9, "x", False)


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
    b = beslis(lezing(), VAKJES, set())
    assert (b.status, b.vakje_id) == (GOEDGEKEURD, "a")


def test_beslis_zonder_lezing_is_twijfel():
    assert beslis(None, VAKJES, set()).status == TWIJFEL


def test_beslis_lage_zekerheid_is_twijfel():
    b = beslis(lezing(zekerheid=0.5), VAKJES, set())
    assert (b.status, b.vakje_id) == (TWIJFEL, "a") and "50%" in b.reden


def test_beslis_tegenstrijdig_is_twijfel():
    b = beslis(lezing(vakje=3, item="Twisted bow"), VAKJES, set())
    assert b.status == TWIJFEL and "Dragon warhammer" in b.reden


def test_beslis_item_niet_te_controleren_is_twijfel():
    assert beslis(lezing(item="Iets anders"), VAKJES, set()).status == TWIJFEL
    assert beslis(lezing(vakje=None, item="tbow"), VAKJES, set()).status == TWIJFEL


def test_beslis_al_af_is_afgekeurd():
    b = beslis(lezing(), VAKJES, {"a"})
    assert (b.status, b.vakje_id) == (AFGEKEURD, "a")


def test_beslis_geen_drop():
    assert beslis(lezing(vakje=None, item="", geen_drop=True), VAKJES, set()).status == AFGEKEURD
    assert beslis(lezing(vakje=None, item="", geen_drop=True, zekerheid=0.4), VAKJES, set()).status == TWIJFEL
    assert beslis(lezing(vakje=99, item="Abyssal whip"), VAKJES, set()).status == TWIJFEL


def test_beslis_handmatige_modus():
    assert beslis(lezing(), VAKJES, set(), automatisch=False).status == TWIJFEL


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


def test_afgevinkt_en_ranglijst():
    inz = [
        {"team_id": "t1", "vakje_id": "a", "status": GOEDGEKEURD, "naam": "Piet", "created_at": "2"},
        {"team_id": "t1", "vakje_id": "a", "status": GOEDGEKEURD, "naam": "Jan", "created_at": "1"},
        {"team_id": "t1", "vakje_id": "b", "status": TWIJFEL, "created_at": "3"},
        {"team_id": "t2", "vakje_id": "b", "status": GOEDGEKEURD, "created_at": "4"},
        {"team_id": "t2", "vakje_id": "c", "status": GOEDGEKEURD, "created_at": "5"},
    ]
    assert afgevinkt(inz, "t1")["a"]["naam"] == "Jan" and set(afgevinkt(inz, "t1")) == {"a"}
    stand = ranglijst(2, TEAMS, VAKJES, inz)
    assert [t.naam for t, _ in stand] == ["Blauw", "Rood"]


# ---------------------------------------------------------------------------- kaart
def _png(kleur=(255, 0, 0)):
    uit = io.BytesIO()
    Image.new("RGBA", (24, 24), kleur).save(uit, format="PNG")
    return uit.getvalue()


def test_teken_kaart_geeft_png_met_juiste_maat():
    info = KaartInfo("Winterbingo", "Rood", 2, VAKJES, {0: "Jan"}, voortgang(2, {0}))
    png = teken_kaart(info, {1: _png(), 2: b"geen afbeelding"})
    img = Image.open(io.BytesIO(png))
    assert img.format == "PNG" and img.width == 10 + 2 * 180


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

    async def upload_screenshot(self, pad, _data, _mime):
        self.uploads.append(pad)
        return True

    async def werk_inzending_bij(self, inzending_id, velden):
        self.inzendingen[inzending_id].update(velden)


class NepGemini:
    def __init__(self, antwoord):
        self.antwoord = antwoord
        self.opdrachten = []

    async def lees_afbeelding(self, functie, data, mime, opdracht):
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
