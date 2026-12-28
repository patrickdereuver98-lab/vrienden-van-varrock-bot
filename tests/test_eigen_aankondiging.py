"""Een aankondiging die staff zelf schreef komt precies zo in Discord."""

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from src.cogs.events import Events
from src.services.event_engine import EventInfo, TriggerSoort, bepaal_triggers
from src.services.gemini_writer import GeminiWriter
from src.services.instellingen import uit_rijen

NU = datetime(2026, 12, 22, 19, 0, tzinfo=timezone.utc)


def _embed(tekst: str, aankondiging: str):
    ev = EventInfo("1", "BOTW", "Zulrah-week", "zulrah", NU, NU + timedelta(days=7), aankondiging=aankondiging)
    return Events._aankondiging_embed(None, ev, uit_rijen({}), tekst, eigen=bool(aankondiging))  # type: ignore[arg-type]


def test_eigen_tekst_krijgt_geen_zinnen_van_de_bot():
    e = _embed("Kom Zulrah slaan!", "Kom Zulrah slaan!")
    assert e.description == "Kom Zulrah slaan!"
    assert not (e.footer and e.footer.text and "Wise Old Man" in e.footer.text)


def test_tekst_van_de_bot_houdt_wikilink_en_tip():
    e = _embed("Gemini-tekst", "")
    assert "OSRS Wiki" in e.description
    assert e.footer.text and "Wise Old Man" in e.footer.text


def test_invulwoorden_mogen_alleen_als_ze_gevraagd_zijn():
    class Nep(GeminiWriter):
        async def _genereer(self, *a, **k):
            return "Wachtwoord: {wachtwoord}, in {kanaal}"

    w = Nep(api_key=None, client=object())
    invoer = {"feiten": "- Drop-event", "vaste_tekst": "vast", "behoud": ["{wachtwoord}", "{kanaal}"]}
    assert asyncio.run(w.schrijf_bericht(invoer)) == ("Wachtwoord: {wachtwoord}, in {kanaal}", True)
    assert asyncio.run(w.schrijf_bericht({**invoer, "behoud": []})) == ("vast", False)


def test_eigen_herinnering_gaat_er_precies_zo_uit():
    verstuurd = []

    class Bot:
        async def stuur(self, soort, inhoud=None, **_):
            verstuurd.append((soort, inhoud))
            return "bericht"

    class Cog:
        bot = Bot()

    for soort, sleutel in ((TriggerSoort.HERINNERING_START, "herinnering_start"),
                           (TriggerSoort.HERINNERING_EINDE, "herinnering_einde")):
        ev = EventInfo("1", "BOTW", "Zulrah-week", "zulrah", NU, NU + timedelta(days=7), teksten={sleutel: "Nog even!"})
        asyncio.run(Events._post_trigger(Cog(), ev, soort, uit_rijen({}), NU))  # type: ignore[arg-type]
    assert verstuurd == [("events", "Nog even!"), ("events", "Nog even!")]


def test_eigen_herinnering_valt_niet_weg_bij_de_aankondiging():
    kort_voor = NU - timedelta(minutes=10)
    zonder = EventInfo("1", "BOTW", "Zulrah-week", "zulrah", NU, NU + timedelta(days=7))
    met = EventInfo("1", "BOTW", "Zulrah-week", "zulrah", NU, NU + timedelta(days=7),
                    teksten={"herinnering_start": "Kom!"})
    assert bepaal_triggers(zonder, kort_voor, set())[0].dekt
    assert not bepaal_triggers(met, kort_voor, set())[0].dekt


@pytest.mark.parametrize(("tekst", "staff", "bewaard"), [
    ("Kom gezellig!", "", True), ("x" * 1900, "", True), ("x" * 1901, "", False), ("Bot", "Van staff", False),
])
def test_geplaatste_aankondiging_wordt_alleen_bewaard_als_hij_past(tekst, staff, bewaard):
    opslag: list[str] = []

    class Repo:
        async def bewaar_aankondiging(self, _id, t):
            opslag.append(t)

    cog = Events.__new__(Events)
    cog.bot = SimpleNamespace(repo=Repo())
    ev = SimpleNamespace(id="e", title="T", aankondiging=staff)
    asyncio.run(cog._bewaar_aankondiging(ev, tekst))
    assert opslag == ([tekst] if bewaard else [])
