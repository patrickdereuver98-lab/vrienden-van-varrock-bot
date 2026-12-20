"""Wie is staff: beheerrechten, de oude staffrol, of de gekozen rol en hoger (standaard Captain)."""

from types import SimpleNamespace

from src.bot.commando import is_staff
from src.services.instellingen import Instellingen


def _rol(id_: int, naam: str, positie: int, *, managed: bool = False):
    return SimpleNamespace(id=id_, name=naam, position=positie, managed=managed, is_default=lambda: positie == 0)


IEDEREEN = _rol(1, "@everyone", 0)
LID = _rol(2, "Lid", 1)
CAPTAIN = _rol(3, "Captain", 5)
GENERAAL = _rol(4, "General", 6)
BOOSTER = _rol(5, "Server Booster", 9, managed=True)
ROLLEN = [IEDEREEN, LID, CAPTAIN, GENERAAL, BOOSTER]


def _lid(*rollen, beheer: bool = False):
    guild = SimpleNamespace(roles=ROLLEN, get_role=lambda i: next((r for r in ROLLEN if r.id == i), None))
    rechten = SimpleNamespace(manage_guild=beheer, manage_messages=False)
    return SimpleNamespace(guild=guild, guild_permissions=rechten, roles=[IEDEREEN, *rollen])


def test_captain_en_hoger_standaard():
    inst = Instellingen()
    assert is_staff(_lid(CAPTAIN), inst)
    assert is_staff(_lid(GENERAAL), inst)
    assert not is_staff(_lid(LID), inst)


def test_gekozen_rol_wint_van_captain():
    inst = Instellingen()
    inst.event_staff_vanaf_rol = GENERAAL.id
    assert not is_staff(_lid(CAPTAIN), inst)
    assert is_staff(_lid(GENERAAL), inst)


def test_everyone_als_drempel_maakt_niemand_staff():
    inst = Instellingen()
    inst.event_staff_vanaf_rol = IEDEREEN.id
    assert not is_staff(_lid(LID), inst)


def test_booster_rol_telt_niet_mee():
    assert not is_staff(_lid(LID, BOOSTER), Instellingen())


def test_server_beheren_is_altijd_staff():
    assert is_staff(_lid(beheer=True), Instellingen())
