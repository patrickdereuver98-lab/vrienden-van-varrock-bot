import discord

from src.services.bot_rechten import NODIG, ontbrekend


def test_niets_mist_met_alle_rechten():
    rechten = discord.Permissions.all()
    assert ontbrekend(lambda v: getattr(rechten, v, False)) == []


def test_noemt_wat_mist_en_een_van_de_vlaggen_is_genoeg():
    heeft = {v for vlaggen in NODIG.values() for v in vlaggen} - {"create_events", "manage_events", "pin_messages"}
    assert ontbrekend(heeft.__contains__) == ["Evenementen maken"]


def test_alle_vlaggen_bestaan_in_discord():
    geldig = set(discord.Permissions.VALID_FLAGS)
    assert {v for vlaggen in NODIG.values() for v in vlaggen} <= geldig
