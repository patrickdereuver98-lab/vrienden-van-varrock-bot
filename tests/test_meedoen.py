"""Knop "Ik doe mee" onder een aankondiging, en winnaars die staff zelf kiest."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import discord
import pytest

from src.bot.knoppen import MeedoenKnop, meedoen_view
from src.cogs.events import Events
from src.services.discord_events import bouw_spec
from src.services.dm_engine import DmLid, Winst, schrijf_dm, winst_dms
from src.services.event_engine import MAX_VELD, EventInfo, deelnemers_veld
from src.services.instellingen import uit_rijen

ID = "11111111-1111-1111-1111-111111111111"
NU = datetime.now(timezone.utc)


def _rij(**extra):
    return {"id": ID, "type": "LOS", "title": "Callisto mass", "metric": "", "status": "gepland", "prijzen": [],
            "starts_at": (NU + timedelta(hours=5)).isoformat(), "ends_at": (NU + timedelta(hours=7)).isoformat(),
            "meedoen": True, "locatie": "world 444", "aankondiging": "Kom mee!", **extra}


class Repo:
    def __init__(self, rij):
        self.rij, self.mee, self.velden = rij, {}, {}

    async def event(self, _id):
        return self.rij

    async def wissel_deelname(self, _id, discord_id, naam):
        if self.mee.pop(discord_id, None):
            return False
        self.mee[discord_id] = naam
        return True

    async def deelnemers(self, _id):
        return list(self.mee.values())

    async def werk_event_bij(self, _id, velden):
        self.velden |= velden

    async def bewaar_aankondiging(self, *_):
        pass

    async def log(self, *_):
        pass


def _cog(repo, bot=None):
    cog = Events.__new__(Events)
    cog.bot = bot or SimpleNamespace(repo=repo)
    cog._meedoen_sloten = {}
    return cog


class Bericht:
    def __init__(self, embed):
        self.embeds = [embed]

    async def fetch(self):
        return self


class Klik:
    def __init__(self, uid, naam, bericht):
        self.user = SimpleNamespace(id=uid, display_name=naam)
        self.message = bericht

    async def edit_original_response(self, embed):
        self.message.embeds = [embed]


def test_telling_en_namen_passen_in_een_veld():
    assert deelnemers_veld([]) == ("🙋 Doen mee (0)", "Nog niemand. Wie is de eerste?")
    assert deelnemers_veld(["Ana", "Bob"]) == ("🙋 Doen mee (2)", "Ana, Bob")
    kop, tekst = deelnemers_veld([f"Speler nummer {i}" for i in range(200)])
    assert kop == "🙋 Doen mee (200)"
    assert len(tekst) <= MAX_VELD and " en nog " in tekst
    getoond, rest = tekst.rsplit(" en nog ", 1)
    assert len(getoond.split(", ")) + int(rest) == 200


async def test_klikken_meldt_aan_en_weer_af_en_telt_mee():
    repo = Repo(_rij())
    cog = _cog(repo)
    bericht = Bericht(discord.Embed(title="x").add_field(name="Start", value="nu"))
    assert "je doet mee" in await cog.wissel_deelname(Klik(1, "Ana_B", bericht), ID)
    await cog.wissel_deelname(Klik(2, "@everyone", bericht), ID)
    velden = bericht.embeds[0].fields
    assert [v.name for v in velden] == ["Start", "🙋 Doen mee (2)"]
    assert "Ana\\_B" in velden[1].value and "@everyone" not in velden[1].value
    assert "afgemeld" in await cog.wissel_deelname(Klik(1, "Ana_B", bericht), ID)
    assert bericht.embeds[0].fields[1].name == "🙋 Doen mee (1)"


@pytest.mark.parametrize("extra", [
    {"status": "geannuleerd"}, {"meedoen": False}, {"ends_at": (NU - timedelta(minutes=1)).isoformat()}])
async def test_aanmelden_kan_niet_als_het_event_weg_of_voorbij_is(extra):
    repo = Repo(_rij(**extra))
    await _cog(repo).wissel_deelname(Klik(1, "Ana", None), ID)
    assert not repo.mee


@pytest.mark.parametrize("meedoen", [True, False])
async def test_aankondiging_krijgt_plek_en_knop(meedoen):
    from src.db.repository import event_uit_rij
    verstuurd = {}

    class Bot:
        repo = Repo(_rij(meedoen=meedoen, discord_event_id="1"))

        async def stuur(self, _soort, _inhoud, embed, instellingen, **extra):
            verstuurd.update(extra, embed=embed)
            return SimpleNamespace(id=5)

    bot = Bot()
    await _cog(bot.repo, bot)._kondig_aan(event_uit_rij(bot.repo.rij), uit_rijen({}))
    namen = [v.name for v in verstuurd["embed"].fields]
    assert "📍 Waar" in namen
    assert ("view" in verstuurd) is meedoen
    assert ("🙋 Doen mee (0)" in namen) is meedoen


async def test_knop_onthoudt_het_event_in_de_custom_id():
    knop = meedoen_view(ID).children[0]
    treffer = MeedoenKnop.__discord_ui_compiled_template__.fullmatch(knop.custom_id)
    assert treffer and treffer["event"] == ID


def test_plek_staat_in_de_discord_agenda():
    ev = EventInfo(ID, "LOS", "Mass", "", NU, NU + timedelta(hours=2), locatie="world 444")
    assert bouw_spec(ev).locatie == "world 444"


def test_dm_zonder_score_als_staff_de_winnaar_koos():
    lid = DmLid("m", "1", "Ana", "Captain")
    w = Winst(ID, "LOS", "Fashion show", lid, "Ana", 1, 0, "10M gp", NU)
    tekst = schrijf_dm(winst_dms([w])[0], {})
    assert "Fashion show" in tekst and "10M gp" in tekst
    assert "XP" not in tekst and "{" not in tekst and " met " not in tekst
