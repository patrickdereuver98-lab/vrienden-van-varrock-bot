"""Een aankondiging die staff zelf schreef komt precies zo in Discord."""

import asyncio
from datetime import datetime, timedelta, timezone

from src.cogs.events import Events
from src.services.event_engine import EventInfo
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
