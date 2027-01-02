"""Rank-ups: één bericht per dag in #ranks, aangevuld als er later die dag meer bijkomen."""

import asyncio
from datetime import date, timedelta
from types import SimpleNamespace

import discord

from src.cogs.progression import Progressie
from src.services.instellingen import Instellingen
from src.services.rank_engine import (
    RankActie,
    RankBesluit,
    RankupRij,
    rankup_bericht_tekst,
)
from src.services.sync_service import RankKandidaat

VANDAAG = date(2026, 12, 18)


def _rij(naam, datum=VANDAAG, klaar=False):
    return RankupRij(naam, "Recruit", "Guardian", datum, f"**{naam}**\nRecruit → **Guardian**\nGz!", klaar)


def test_berichttekst_met_meegeschoven_rankups():
    gisteren = VANDAAG - timedelta(days=1)
    titel, tekst = rankup_bericht_tekst([_rij("Oud1", gisteren), _rij("Oud2", gisteren), _rij("Oud3", gisteren),
                                         _rij("Nieuw")], VANDAAG)
    assert titel == "⬆️ Nog 4 rank-ups open"
    assert tekst == ("__18 december__\n**Nieuw**\nRecruit → **Guardian**\nGz!\n\n__17 december__\n"
                     + "\n".join(f"**Oud{i}**: Recruit → **Guardian**" for i in (1, 2, 3)))


def test_berichttekst_afgevinkt():
    titel, tekst = rankup_bericht_tekst([_rij("Jan", klaar=True), _rij("Piet")], VANDAAG)
    assert titel == "⬆️ Nog 1 rank-up open" and "✅ **Jan**" in tekst and "✅ **Piet**" not in tekst
    assert rankup_bericht_tekst([_rij("Jan", klaar=True)], VANDAAG)[0] == "✅ Alle rank-ups toegekend"


def test_berichttekst_past_in_een_embed():
    _, tekst = rankup_bericht_tekst([_rij(f"Speler{i}" + "x" * 90) for i in range(100)], VANDAAG)
    assert len(tekst) <= 4000 and tekst.endswith("(zie het dashboard bij Ranks)")


class NepKanaal(discord.TextChannel):
    """Onthoudt per bericht de embed en de reacties."""

    def __init__(self):
        self.id, self.berichten, self.vinkjes, self.hapert = 5, {}, set(), False

    def get_partial_message(self, bericht_id):
        kanaal = self

        class Deel:
            id, channel = bericht_id, kanaal

            async def edit(self, embed):
                kanaal.berichten[bericht_id] = embed
                return self

            async def delete(self):
                if kanaal.hapert:
                    raise discord.HTTPException(SimpleNamespace(status=500, reason="stuk"), "stuk")
                del kanaal.berichten[bericht_id]

            async def add_reaction(self, _):
                kanaal.vinkjes.add(bericht_id)

            async def remove_reaction(self, *_):
                kanaal.vinkjes.discard(bericht_id)

        return Deel()


class NepRepo:
    def __init__(self):
        self.instellingen: dict = {}
        self.rijen: list[dict] = []
        self.leden: dict = {}
        self.dag = VANDAAG

    async def claim_melding(self, soort, sleutel, payload=None, **kw):
        if any(r["sleutel"] == sleutel for r in self.rijen):
            return False
        self.rijen.append({"id": len(self.rijen) + 1, "sleutel": sleutel, "payload": payload, "message_id": None,
                           "channel_id": None, "afgevinkt_op": None, "created_at": f"{self.dag}T03:00:00+00:00"})
        return True

    async def bevestig_melding(self, sleutel, kanaal, bericht):
        rij = next(r for r in self.rijen if r["sleutel"] == sleutel)
        rij["channel_id"], rij["message_id"] = str(kanaal), str(bericht)

    async def geef_claim_vrij(self, sleutel):
        self.rijen = [r for r in self.rijen if r["sleutel"] != sleutel]

    async def open_rankup_meldingen(self, test):
        return [dict(r) for r in self.rijen if r["message_id"] and not r["afgevinkt_op"]
                and r["sleutel"].startswith("test:") == test]

    async def rankups_op_bericht(self, message_id):
        return [dict(r) for r in self.rijen if r["message_id"] == message_id]

    async def verplaats_meldingen(self, ids, kanaal, bericht):
        for r in self.rijen:
            if r["id"] in ids:
                r["channel_id"], r["message_id"] = str(kanaal), str(bericht)

    def vink(self, *ids):
        for r in self.rijen:
            if r["id"] in ids:
                r["afgevinkt_op"] = "nu"

    async def instelling(self, key):
        return self.instellingen.get(key)

    async def zet_instelling(self, key, waarde):
        self.instellingen[key] = waarde

    async def lid(self, member_id):
        return None

    async def werk_lid_bij(self, member_id, velden):
        self.leden[member_id] = velden

    async def log_rank_wijziging(self, *a):
        pass


def _kandidaat(i):
    b = RankBesluit(f"m{i}", RankActie.PROMOVEREN, "Recruit", "Guardian", 30, "30 dagen")
    return RankKandidaat(b, {"discord_id": None}, f"Speler{i}")


def _cog():
    repo, kanaal = NepRepo(), NepKanaal()
    inst = Instellingen(test_mode=False)
    inst.kanalen["ranks"] = 5

    async def stuur(soort, inhoud=None, embed=None, instellingen=None):
        bericht_id = 101 + len(kanaal.berichten)
        kanaal.berichten[bericht_id] = embed
        return SimpleNamespace(id=bericht_id, channel=kanaal)

    async def geef(*a):
        return kanaal if a else None

    async def instellingen():
        return inst

    async def teksten():
        return {}

    cog = Progressie.__new__(Progressie)  # zonder de planner te starten
    cog._rankup_slot = asyncio.Lock()
    cog.bot = SimpleNamespace(repo=repo, stuur=stuur, _kanaal=geef, instellingen=instellingen, teksten=teksten,
                              user=object())
    return cog, repo, kanaal, inst


def _meld(cog, inst, nummers, dag):
    cog.bot.repo.dag = dag
    return asyncio.run(cog._meld_promoties([_kandidaat(i) for i in nummers], {}, inst, {}, dag))


def test_rankups_in_een_bericht_per_dag():
    cog, repo, kanaal, inst = _cog()
    assert _meld(cog, inst, [1, 2], VANDAAG) == 2
    assert _meld(cog, inst, [3], VANDAAG) == 1
    assert list(kanaal.berichten) == [101]  # later die dag: hetzelfde bericht aangevuld
    embed = kanaal.berichten[101]
    assert embed.title == "⬆️ Nog 3 rank-ups open"
    blokjes = embed.description.removeprefix("__18 december__\n").split("\n\n")
    assert [b.splitlines()[0] for b in blokjes] == ["**Speler1**", "**Speler2**", "**Speler3**"]
    assert len({b.splitlines()[2] for b in blokjes}) == 3  # niet twee keer dezelfde grap
    assert repo.leden["m1"]["current_rank"] == "Guardian"
    assert _meld(cog, inst, [1], VANDAAG) == 0  # al gemeld


def test_open_rankups_schuiven_mee_en_staan_niet_dubbel():
    cog, repo, kanaal, inst = _cog()
    morgen = VANDAAG + timedelta(days=1)
    _meld(cog, inst, [1, 2, 3], VANDAAG)
    _meld(cog, inst, [4], morgen)
    assert list(kanaal.berichten) == [102]  # alles stond nog open: het oude bericht is weg
    assert kanaal.berichten[102].title == "⬆️ Nog 4 rank-ups open"
    assert "**Speler1**: Recruit → **Guardian**" in kanaal.berichten[102].description
    assert {r["message_id"] for r in repo.rijen} == {"102"}

    repo.vink(1, 4)
    asyncio.run(cog.werk_rankup_bericht_bij())
    tekst = kanaal.berichten[102].description
    assert kanaal.berichten[102].title == "⬆️ Nog 2 rank-ups open"
    assert "Speler1" not in tekst and "✅ **Speler4**" in tekst


def test_afgehandelde_rankups_blijven_in_het_oude_bericht():
    cog, repo, kanaal, inst = _cog()
    morgen = VANDAAG + timedelta(days=1)
    _meld(cog, inst, [1, 2], VANDAAG)
    repo.vink(1)
    _meld(cog, inst, [3], morgen)
    oud, nieuw = kanaal.berichten[101], kanaal.berichten[102]
    assert oud.title == "✅ Alle rank-ups toegekend" and 101 in kanaal.vinkjes
    assert "Speler1" in oud.description and "Speler2" not in oud.description
    assert "Speler2" in nieuw.description and "Speler1" not in nieuw.description


def test_weer_opengezet_komt_in_het_nieuwste_bericht():
    cog, repo, kanaal, inst = _cog()
    _meld(cog, inst, [1], VANDAAG)
    repo.vink(1)
    _meld(cog, inst, [2], VANDAAG + timedelta(days=1))
    repo.rijen[0]["afgevinkt_op"] = None
    asyncio.run(cog.werk_rankup_bericht_bij())
    assert list(kanaal.berichten) == [102]
    assert kanaal.berichten[102].title == "⬆️ Nog 2 rank-ups open"


def test_mislukt_opschonen_wordt_later_opnieuw_geprobeerd():
    cog, repo, kanaal, inst = _cog()
    _meld(cog, inst, [1], VANDAAG)
    kanaal.hapert = True
    _meld(cog, inst, [2], VANDAAG + timedelta(days=1))
    assert repo.rijen[0]["message_id"] == "101"  # nog niet verhuisd
    kanaal.hapert = False
    asyncio.run(cog.werk_rankup_bericht_bij())
    assert list(kanaal.berichten) == [102] and repo.rijen[0]["message_id"] == "102"


def test_echte_rankups_gaan_niet_in_een_testbericht():
    cog, repo, kanaal, inst = _cog()
    _meld(cog, inst, [1], VANDAAG)
    repo.instellingen["rankup_dagbericht"]["test"] = True
    voor = dict(kanaal.berichten)
    asyncio.run(cog.werk_rankup_bericht_bij())
    assert kanaal.berichten == voor


def test_oud_rank_overzicht_gaat_een_keer_weg():
    weg, stuk = [], {"3"}
    opslag = {"rank_overzicht_bericht": [{"kanaal": "5", "bericht": n} for n in ("1", "2", "3")]}

    class Deel:
        def __init__(self, nr): self.nr = str(nr)
        async def delete(self):
            if self.nr == "2":
                raise discord.NotFound(SimpleNamespace(status=404, reason=""), "weg")
            if self.nr in stuk:
                raise discord.HTTPException(SimpleNamespace(status=500, reason=""), "hapert")
            weg.append(self.nr)

    async def _kanaal(_): return SimpleNamespace(get_partial_message=Deel)
    async def instelling(sleutel): return opslag.get(sleutel)
    async def zet_instelling(sleutel, waarde): opslag[sleutel] = waarde
    cog = Progressie.__new__(Progressie)
    cog.bot = SimpleNamespace(_kanaal=_kanaal, repo=SimpleNamespace(instelling=instelling,
                                                                    zet_instelling=zet_instelling))
    asyncio.run(cog.ruim_rankup_overzicht_op())
    assert weg == ["1"] and opslag["rank_overzicht_bericht"] == [{"kanaal": "5", "bericht": "3"}]
    stuk.clear()
    asyncio.run(cog.ruim_rankup_overzicht_op())
    assert weg == ["1", "3"] and opslag["rank_overzicht_bericht"] == []
