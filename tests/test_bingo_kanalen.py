"""Teamkanalen van de bingo: namen, rechten, wie staff is en het aanmaken/bijwerken in Discord."""

from types import SimpleNamespace

import discord
import pytest

from src.bot.teamkanalen import TeamKanalen
from src.services.bingo_engine import Team, Vakje
from src.services.bingo_kanalen import (
    SOORTEN,
    info_tekst,
    kanaalnamen,
    ontbrekende_rechten,
    rechten,
    staffrol_ids,
    wil_teamkanalen,
)
from src.services.instellingen import Instellingen


# ---------------------------------------------------------------------------- puur
def test_kanaalnamen():
    verwacht = {"categorie": "Bingo · Team Rood", "info": "info-rood", "inleveren": "inleveren-rood",
                "chat": "chat-rood", "spraak": "Team Rood"}
    assert kanaalnamen(Team("t", "Team Rood")) == kanaalnamen(Team("t", "Rood")) == verwacht
    assert kanaalnamen(Team("t", "Één & Twee!"))["chat"] == "chat-een-twee"
    assert kanaalnamen(Team("abcdef", "🔥"))["chat"] == "chat-team-abcd"


def test_rechten():
    assert all(rechten("iedereen", s) == {"view_channel": False} for s in SOORTEN)
    assert rechten("lid", "info")["send_messages"] is False and rechten("lid", "info")["view_channel"]
    assert rechten("lid", "inleveren")["attach_files"] and rechten("lid", "spraak")["connect"]
    assert rechten("staff", "info")["send_messages"]


def test_staffrol_ids_vanaf_general():
    rollen = [{"id": 1, "naam": "Owner", "positie": 55}, {"id": 2, "naam": "Bots", "positie": 51, "overslaan": True},
              {"id": 3, "naam": "General", "positie": 45}, {"id": 4, "naam": "Captain", "positie": 44}]
    assert staffrol_ids(rollen, None) == [1, 3]
    assert staffrol_ids(rollen, 4) == [1, 3, 4]
    assert staffrol_ids(rollen, 99) == [] and staffrol_ids(rollen[3:], None) == []


def test_wil_teamkanalen():
    assert not wil_teamkanalen({}, [Team("t", "Clan")])  # iedereen in één team
    assert wil_teamkanalen({}, [Team("t", "A"), Team("u", "B")])
    assert not wil_teamkanalen({"team_kanalen": False}, [Team("t", "A"), Team("u", "B")])


def test_ontbrekende_rechten():
    alles = {"manage_channels": True, "manage_roles": True, "view_channel": True, "connect": True}
    assert ontbrekende_rechten(alles) == []
    assert ontbrekende_rechten({**alles, "manage_channels": False}) == ["Kanalen beheren"]


def test_info_tekst_past_in_een_bericht():
    team = Team("t", "Rood", kanalen={"inleveren": "77"})
    tekst = info_tekst("Winterbingo", team, [Vakje(str(i), i, "Lange itemnaam " * 5) for i in range(49)])
    assert "<#77>" in tekst and "1. Lange" in tekst and "de rest staat op het plaatje" in tekst and len(tekst) <= 2000


# ---------------------------------------------------------------------------- Discord (nagebootst)
class NepKanaal:
    def __init__(self, guild, kid, name, overwrites, category=None):
        self.guild, self.id, self.name, self.overwrites, self.category = guild, kid, name, overwrites, category
        self.edits = []

    async def edit(self, *, reason, **velden):
        self.edits.append(velden)
        for k, v in velden.items():
            setattr(self, k, v)

    async def delete(self, *, reason):
        del self.guild.kanalen[self.id]


class Doel(SimpleNamespace):
    """Rol of lid; net als in discord.py te gebruiken als sleutel."""
    __hash__ = object.__hash__


def rol(rid, name, position, members=(), managed=False):
    return Doel(id=rid, name=name, position=position, members=members, managed=managed,
                is_default=lambda: position == 0)


class NepGuild:
    def __init__(self, rechten_bot=None):
        self.me = Doel(id=999, guild_permissions=rechten_bot or discord.Permissions.all())
        bot = SimpleNamespace(bot=True)
        self.roles = [rol(1, "@everyone", 0), rol(44, "Captain", 44), rol(45, "General", 45),
                      rol(51, "Bot", 51, [bot]), rol(55, "Owner", 55)]
        self.default_role = self.roles[0]
        self.leden = {i: Doel(id=i, bot=False, roles=[]) for i in (101, 102, 103)}
        self.kanalen: dict[int, NepKanaal] = {}
        self.volgende = 1000

    def get_role(self, rid): return next((r for r in self.roles if r.id == rid), None)
    def get_member(self, lid): return self.leden.get(lid)
    def get_channel(self, kid): return self.kanalen.get(kid)

    async def fetch_member(self, _lid): raise discord.NotFound(SimpleNamespace(status=404, reason=""), "weg")
    async def fetch_channel(self, _kid): raise discord.NotFound(SimpleNamespace(status=404, reason=""), "weg")

    async def _maak(self, name, *, overwrites, reason, category=None):
        self.volgende += 1
        self.kanalen[self.volgende] = NepKanaal(self, self.volgende, name, overwrites, category)
        return self.kanalen[self.volgende]

    create_category = create_text_channel = create_voice_channel = _maak


def opstelling(guild, *teams):
    db = {t.id: t for t in teams}

    class Repo:
        async def zet_team_kanalen(self, team_id, kanalen):
            t = db[team_id]
            db[team_id] = Team(t.id, t.naam, t.rol_id, t.leden, dict(kanalen))

    async def lees(_bingo_id):
        return list(db.values())

    return TeamKanalen(SimpleNamespace(guild=lambda: guild, repo=Repo())), lees, db


INST = Instellingen(test_mode=False)


def ziet(kanaal):
    return {t.id for t, o in kanaal.overwrites.items() if o.view_channel}


async def test_maakt_vier_kanalen_per_team_alleen_voor_team_en_staff():
    guild = NepGuild()
    tk, lees, db = opstelling(guild, Team("a", "Rood", None, ("101", "888")), Team("b", "Blauw", None, ("102",)))
    tekst = await tk.werk_bij("bingo", lees, INST)
    assert "2 teams" in tekst and "10 nieuw" in tekst and "1 teamlid zit niet" in tekst
    rood = {s: guild.kanalen[int(db["a"].kanalen[s])] for s in ("categorie", *SOORTEN)}
    for kanaal in rood.values():
        assert ziet(kanaal) == {101, 45, 55, 999}  # geen Captain, geen botrol, geen team Blauw
        assert kanaal.overwrites[guild.default_role].view_channel is False
    assert rood["chat"].category is rood["categorie"]
    assert rood["info"].overwrites[guild.leden[101]].send_messages is False
    # Nog een keer: niets nieuws en niets te bewerken.
    assert "0 nieuw" in await tk.werk_bij("bingo", lees, INST)
    assert not any(k.edits for k in guild.kanalen.values())


async def test_wissel_van_team_en_nieuwe_naam():
    guild = NepGuild()
    tk, lees, db = opstelling(guild, Team("a", "Rood", None, ("101",)), Team("b", "Blauw", None, ("102",)))
    await tk.werk_bij("bingo", lees, INST)
    db["a"] = Team("a", "Zamorak", None, ("103",), db["a"].kanalen)
    db["b"] = Team("b", "Blauw", None, ("102", "101"), db["b"].kanalen)
    del guild.kanalen[int(db["b"].kanalen["chat"])]  # met de hand verwijderd in Discord
    assert "1 nieuw" in await tk.werk_bij("bingo", lees, INST, alleen_bestaande=True)
    chat = guild.kanalen[int(db["a"].kanalen["chat"])]
    assert chat.name == "chat-zamorak" and 103 in ziet(chat) and 101 not in ziet(chat)
    assert 101 in ziet(guild.kanalen[int(db["b"].kanalen["chat"])])


async def test_hoge_teamrol_is_geen_staff_en_oude_teamrol_geeft_geen_toegang():
    guild = NepGuild()
    verhuisd, staflid = guild.leden[101], guild.leden[103]
    rood, blauw = rol(60, "Team Rood", 60, [verhuisd, staflid]), rol(61, "Team Blauw", 61)
    guild.roles += [rood, blauw]
    verhuisd.roles, staflid.roles = [rood], [rood, guild.get_role(45)]
    # 101 en 103 hebben nog de rol van Rood, maar staan op de lijst van Blauw.
    tk, lees, db = opstelling(guild, Team("a", "Rood", "60"), Team("b", "Blauw", "61", ("101", "103")))
    await tk.werk_bij("bingo", lees, INST)
    chat_rood = guild.kanalen[int(db["a"].kanalen["chat"])]
    chat_blauw = guild.kanalen[int(db["b"].kanalen["chat"])]
    assert ziet(chat_rood) == {60, 45, 55, 999}
    assert chat_rood.overwrites[verhuisd].view_channel is False and staflid not in chat_rood.overwrites
    assert ziet(chat_blauw) == {61, 101, 103, 45, 55, 999}


async def test_fout_bij_een_team_houdt_de_rest_niet_op():
    guild = NepGuild()
    maak = guild.create_category

    async def kapot(name, **kw):
        if "Rood" in name:
            raise RuntimeError("te veel kanalen")
        return await maak(name, **kw)

    guild.create_category = kapot
    tk, lees, db = opstelling(guild, Team("a", "Rood", None, ("101",)), Team("b", "Blauw", None, ("102",)))
    with pytest.raises(RuntimeError, match=r"mislukt voor team Rood \(te veel kanalen\).*1 team"):
        await tk.werk_bij("bingo", lees, INST)
    assert db["a"].kanalen == {} and set(SOORTEN) <= set(db["b"].kanalen)


async def test_alleen_bestaande_maakt_niets_voor_teams_zonder_kanalen():
    guild = NepGuild()
    tk, lees, _ = opstelling(guild, Team("a", "Rood", None, ("101",)))
    await tk.werk_bij("bingo", lees, INST, alleen_bestaande=True)
    assert guild.kanalen == {}


async def test_weigert_zonder_recht_staffrol_of_in_testmodus():
    zonder = discord.Permissions.all()
    zonder.manage_channels = False
    tk, lees, _ = opstelling(NepGuild(zonder), Team("a", "Rood"))
    with pytest.raises(RuntimeError, match="Kanalen beheren"):
        await tk.werk_bij("bingo", lees, INST)
    guild = NepGuild()
    tk, lees, _ = opstelling(guild, Team("a", "Rood"))
    with pytest.raises(RuntimeError, match="testmodus"):
        await tk.werk_bij("bingo", lees, Instellingen(test_mode=True))
    guild.roles = guild.roles[:2]
    with pytest.raises(RuntimeError, match="staffrol"):
        await tk.werk_bij("bingo", lees, INST)
    assert guild.kanalen == {}


async def test_verwijderen_ruimt_alles_op():
    guild = NepGuild()
    tk, lees, db = opstelling(guild, Team("a", "Rood", None, ("101",)))
    await tk.werk_bij("bingo", lees, INST)
    assert await tk.verwijder("bingo", lees) == "4 teamkanalen verwijderd."
    assert guild.kanalen == {} and db["a"].kanalen == {}
