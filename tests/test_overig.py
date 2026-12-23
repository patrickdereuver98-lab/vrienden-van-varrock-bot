"""Tests voor osrs-hulpfuncties, instellingen, Discord-eventspec en Gemini-fallbacks."""

import asyncio
from datetime import datetime, timezone

from src.services.discord_events import bouw_spec
from src.services.event_engine import Deelnemer, EventInfo, bereken_stand
from src.services.gemini_writer import (
    Feiten99,
    FeitenMax,
    FeitenStand,
    GeminiWriter,
    fallback_stand,
    stand_tekst,
)
from src.services.instellingen import uit_rijen
from src.services.osrs import SKILLS, normaliseer_rsn, wom_rol_naar_rank

EV = EventInfo("e1", "SOTW", "Hakweek", "woodcutting",
               datetime(2026, 12, 20, 19, tzinfo=timezone.utc), datetime(2026, 12, 27, 19, tzinfo=timezone.utc))


def test_normaliseer_rsn():
    assert normaliseer_rsn("  Grote_Kneus ") == "grote kneus"
    assert normaliseer_rsn("u-n  f") == "u n f"
    assert normaliseer_rsn(None) == ""
    assert len(SKILLS) == 23


def test_wom_rol():
    assert wom_rol_naar_rank("deputy_owner", {"Deputy owner"}) == "Deputy owner"
    assert wom_rol_naar_rank("onzin", {"Owner"}) is None


def test_instellingen_en_testmodus_routing():
    i = uit_rijen({"test_mode": True, "channel_gz": "123", "channel_test": "999", "channel_bot_logs": "5"})
    assert i.kanaal_voor("gz") == 999 and i.kanaal_voor("bot_logs") == 5
    i.test_mode = False
    assert i.kanaal_voor("gz") == 123
    assert uit_rijen({}).wom_group_id == 24359


def test_discord_spec():
    spec = bouw_spec(EV)
    assert spec.naam == "[SOTW] Hakweek" and "Woodcutting" in spec.omschrijving
    assert "zondag 20 december om 20:00" in spec.omschrijving


def test_los_event_heet_zoals_staff_het_noemt():
    from dataclasses import replace

    from src.services.gemini_writer import FeitenAankondiging, fallback_aankondiging
    met_boss = bouw_spec(replace(EV, type="LOS", title="Slangenjacht", metric="zulrah"))
    assert met_boss.naam == "Slangenjacht" and "kills op Zulrah" in met_boss.omschrijving
    zonder = bouw_spec(replace(EV, type="LOS", title="Verstoppertje", metric=""))
    assert zonder.naam == "Verstoppertje" and "Wise Old Man" not in zonder.omschrijving
    for metric in ("", "zulrah", "fishing"):
        tekst = fallback_aankondiging(FeitenAankondiging("LOS", "Verstoppertje", metric))
        assert "Verstoppertje" in tekst and "of the Week" not in tekst


def test_gemini_zonder_key_valt_terug():
    w = GeminiWriter(api_key=None)
    assert not w.actief
    tekst = asyncio.run(w.schrijf_99(Feiten99("Jan", "woodcutting", 3)))
    assert "Jan" in tekst and "<@" not in tekst and "Woodcutting" in tekst
    assert "MAX" in asyncio.run(w.schrijf_max(FeitenMax("Jan", 23)))


def test_gemini_fout_valt_terug():
    class Kapot:
        class aio:
            class models:
                @staticmethod
                async def generate_content(**_):
                    raise RuntimeError("stuk")
    w = GeminiWriter(api_key=None, client=Kapot())
    stand = bereken_stand([Deelnemer("Jan", 1000)])
    f = FeitenStand("SOTW", "Hakweek", "woodcutting", stand, eindstand=True)
    assert asyncio.run(w.schrijf_stand(f)) == fallback_stand(f)
    assert "Jan wint" in fallback_stand(f)
    assert "1.000 XP" in stand_tekst(f)


def test_aankondiging_met_ai_neemt_wens_mee_en_valt_terug():
    from src.services.gemini_writer import FeitenAankondiging, fallback_aankondiging
    gezien = {}

    class Nep:
        class aio:
            class models:
                @staticmethod
                async def generate_content(**kw):
                    gezien["prompt"] = kw["contents"]

                    class A:
                        text = "Zulrah-week! Wie pakt de meeste kills?"
                    return A()

    f = FeitenAankondiging("BOTW", "Slangenweek", "zulrah", wens="noem de pet")
    tekst = asyncio.run(GeminiWriter(api_key=None, client=Nep()).schrijf_aankondiging(f))
    assert tekst.startswith("Zulrah-week")
    assert "noem de pet" in gezien["prompt"] and "Zulrah" in gezien["prompt"]
    # Zonder AI of zonder key: vaste tekst met het doel erin.
    assert asyncio.run(GeminiWriter(api_key=None).schrijf_aankondiging(f)) == fallback_aankondiging(f)
    assert "kills" in fallback_aankondiging(f) and "Zulrah" in fallback_aankondiging(f)


def test_aankondiging_zonder_boss_vraagt_niet_om_xp():
    from src.services.gemini_writer import FeitenAankondiging
    gezien = []

    class Nep:
        class aio:
            class models:
                @staticmethod
                async def generate_content(**kw):
                    gezien.append(kw["contents"])

                    class A:
                        text = "Verstoppertje! Wie verstopt zich het best?"
                    return A()

    w = GeminiWriter(api_key=None, client=Nep())
    asyncio.run(w.schrijf_aankondiging(FeitenAankondiging("LOS", "Verstoppertje", "", wens="maak het gezellig")))
    assert "gezellig" in gezien[0] and "Verstoppertje" in gezien[0] and "wie de meeste" not in gezien[0]
    asyncio.run(w.schrijf_aankondiging(FeitenAankondiging("LOS", "Verstoppertje", "")))
    assert len(gezien) == 1  # alleen een titel: vaste tekst, geen AI


def test_bossnamen_en_wikilink():
    from src.services.osrs import BOSSES, metric_label, wiki_url
    assert {"brutus", "shellbane_gryphon", "the_fractured_archive"} <= set(BOSSES)
    assert metric_label("kreearra") == "Kree'arra" and metric_label("giant_mole") == "Giant Mole"
    assert wiki_url("tztok_jad").endswith("search=TzTok-Jad")
    assert wiki_url("chambers_of_xeric_challenge_mode").endswith("search=Chambers+of+Xeric%2FChallenge+Mode")
    assert wiki_url("barrows_chests").endswith("search=Barrows")
    assert wiki_url("zulrah").endswith("search=Zulrah")
    from src.services.osrs import WIKI_TITELS
    assert set(WIKI_TITELS) <= set(BOSSES)


def test_rol_voor_lid_zonder_discord_of_rol():
    import asyncio
    from types import SimpleNamespace

    from src.cogs.progression import Progressie

    class Repo:
        def __init__(self, lid):
            self._lid = lid

        async def lid(self, _id):
            return self._lid

        async def rank_tiers(self):
            return [SimpleNamespace(name="Warden", discord_role_id=None)]

    def cog(lid):
        c = Progressie.__new__(Progressie)
        c.bot = SimpleNamespace(repo=Repo(lid))
        return c

    zonder_discord = asyncio.run(cog({"current_rank": "Warden"}).zet_rol_voor_lid("x", None, None))
    assert "Geen Discord" in zonder_discord
    zonder_rol = asyncio.run(cog({"current_rank": "Warden", "discord_id": "1"}).zet_rol_voor_lid("x", None, None))
    assert "geen Discord-rol" in zonder_rol
