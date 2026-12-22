"""Bingo starten met teamkanalen: kaart in het infokanaal, terugval naar #bingo en inleverkanalen onthouden."""

import asyncio
from types import SimpleNamespace

import pytest

from src.cogs.bingo import Bingo
from src.services.bingo_engine import Team, Vakje
from src.services.bingo_service import BingoStaat
from src.services.instellingen import Instellingen

INST = Instellingen(test_mode=False)


class NepKanaal:
    def __init__(self):
        self.berichten, self.bewerkt = [], []

    async def send(self, tekst, **_kw):
        self.berichten.append(tekst)

        async def pin(**_): pass
        return SimpleNamespace(id=500 + len(self.berichten), pin=pin)

    def get_partial_message(self, bericht_id):
        async def edit(**kw): self.bewerkt.append((bericht_id, kw["content"]))
        return SimpleNamespace(edit=edit)


def maak_cog(kanalen_fout=None):
    db = {"a": Team("a", "Rood", None, ("1",)), "b": Team("b", "Blauw", None, ("2",))}
    kanalen = {11: NepKanaal(), 21: NepKanaal()}
    bingo_berichten = []

    def zet(team_id, k):
        db[team_id] = Team(team_id, db[team_id].naam, None, db[team_id].leden, k)

    class Repo:
        async def bingo(self, _id): return {"id": "x", "titel": "Winterbingo", "grootte": 1, "status": "actief"}
        async def zet_team_kanalen(self, team_id, k): zet(team_id, k)

    async def stuur(_soort, tekst=None, **_kw):
        bingo_berichten.append(tekst)
        return object()

    async def kanaal(kid): return kanalen.get(kid)
    async def teams(_id): return list(db.values())
    async def staat(bingo): return BingoStaat(bingo, [Vakje("v", 0, "Twisted bow")], list(db.values()))
    async def niets(*_a, **_kw): return None

    async def werk_bij(*_a, **_kw):
        if kanalen_fout:
            raise RuntimeError(kanalen_fout)
        zet("a", {"info": "11", "inleveren": "12"})
        zet("b", {"info": "21", "inleveren": "22"})

    cog = Bingo.__new__(Bingo)
    cog.bot = SimpleNamespace(repo=Repo(), stuur=stuur, _kanaal=kanaal)
    cog.service = SimpleNamespace(staat=staat, teams=teams)
    cog.kanalen = SimpleNamespace(slot=asyncio.Lock(), werk_bij=werk_bij)
    cog._inlever, cog._info_sleutels = {}, {}
    cog._kaartbestand = niets
    cog.werk_scorebord_bij = niets
    return cog, db, kanalen, bingo_berichten


async def test_start_zet_de_kaart_in_het_infokanaal():
    cog, db, kanalen, bingo = maak_cog()
    assert "2 kaart(en)" in await cog.plaats_kaart({"bingo_id": "x", "start": True}, INST)
    assert len(bingo) == 1 and "infokanaal van je team" in bingo[0]  # één bericht in #bingo, geen losse kaarten
    assert "<#12>" in kanalen[11].berichten[0] and "<#22>" in kanalen[21].berichten[0]
    assert db["a"].kanalen["info_bericht"] == "501"
    assert cog._inlever == {12: "a", 22: "b"}
    # Daarna wordt hetzelfde bericht bewerkt; zonder wijziging gebeurt er niets.
    staat = await cog.service.staat({"id": "x"})
    await cog.werk_teaminfo_bij(staat, INST)
    assert kanalen[11].bewerkt == []
    await cog.plaats_kaart({"bingo_id": "x", "team_id": "a"}, INST)
    assert len(kanalen[11].berichten) == 1 and [b[0] for b in kanalen[11].bewerkt] == [501]
    assert kanalen[21].bewerkt == []


async def test_start_gaat_door_in_bingokanaal_als_kanalen_mislukken():
    cog, _, kanalen, bingo = maak_cog("de bot mist het recht Kanalen beheren")
    with pytest.raises(RuntimeError, match="niet alle teamkanalen zijn klaar: de bot mist"):
        await cog.plaats_kaart({"bingo_id": "x", "start": True}, INST)
    assert len(bingo) == 2 and "begonnen" in bingo[0] and kanalen[11].berichten == []


async def test_start_kaart_in_bingokanaal_als_infokanaal_mislukt():
    cog, _, kanalen, bingo = maak_cog()
    del kanalen[21]  # de bot kan het infokanaal van Blauw niet bereiken
    await cog.plaats_kaart({"bingo_id": "x", "start": True}, INST)
    assert len(kanalen[11].berichten) == 1
    assert len(bingo) == 2 and "begonnen" in bingo[0] and "Blauw" in bingo[1]


async def test_antwoord_voor_ander_team_gaat_naar_dat_team():
    cog, db, kanalen, bingo = maak_cog()
    db["a"] = Team("a", "Rood", None, (), {"inleveren": "11"})
    db["b"] = Team("b", "Blauw", None, (), {"inleveren": "21"})
    staat = await cog.service.staat({"id": "x"})
    await cog._antwoord(staat, "11", "900", "telt voor Blauw", db["b"], INST)
    assert kanalen[21].berichten == ["telt voor Blauw"] and kanalen[11].berichten == [] and bingo == []
