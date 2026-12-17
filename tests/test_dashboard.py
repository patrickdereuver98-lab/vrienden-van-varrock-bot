"""Rooktests voor het dashboard met Streamlit AppTest en een nep-database."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest

pytest.importorskip("streamlit")
from streamlit.testing.v1 import AppTest  # noqa: E402

from dashboard.config import parse_beheerders  # noqa: E402
from src.services.leaderboard import Winnaar  # noqa: E402
from src.services.rank_engine import RankTier  # noqa: E402

NU = datetime.now(timezone.utc)


class NepRepo:
    def __init__(self) -> None:
        self.inst = {"test_mode": True, "feature_welkom": True, "daily_update_time": "10:00",
                     "reminder_minutes": 60, "wom_group_id": 24359, "channel_gz": None}
        self.teksten_ = {}
        self.events_ = []
        self.log = []

    def instellingen(self): return dict(self.inst)
    def zet_instellingen(self, w): self.inst.update(w)
    def teksten(self): return dict(self.teksten_)
    def zet_tekst(self, k, inhoud, door): self.teksten_[k] = {"key": k, "inhoud": inhoud, "updated_by": door,
                                                               "updated_at": NU.isoformat()}
    def verwijder_tekst(self, k): self.teksten_.pop(k, None)
    def events(self, limiet=100): return list(self.events_)
    def maak_event(self, velden):
        rij = {"id": f"e{len(self.events_)}", **velden}
        self.events_.append(rij)
        return rij
    def vraag_annulering(self, event_id):
        for e in self.events_:
            if e["id"] == event_id and e["status"] in ("gepland", "actief"):
                e["status"] = "annuleren"
                return True
        return False
    def winnaars(self):
        return [Winnaar("BOTW", "Zulrah-week", "zulrah", NU - timedelta(days=3), 1, "Anna", 1234)]
    def logboek(self, limiet=200, niveaus=None):
        return [{"created_at": NU.isoformat(), "niveau": "info", "bron": "bot", "bericht": "🔄 sync klaar"}]
    def schrijf_log(self, bericht, niveau="info"): self.log.append(bericht)
    def leden(self):
        return [{"id": "m1", "discord_id": "1", "status": "actief", "current_rank": "Protector",
                 "joined_clan_at": (date.today() - timedelta(days=25)).isoformat(), "manual_override": False,
                 "member_accounts": [{"rsn": "Anna", "is_primary": True}]}]
    def rank_tiers(self):
        return [RankTier("Protector", 10, 0, True, False), RankTier("Bulwark", 20, 30, True, False),
                RankTier("Owner", 200, None, False, True)]
    def werk_rank_bij(self, naam, velden): pass
    def recente_rankups(self, dagen=30):
        return [{"rsn": "Bob", "from_rank": "Protector", "to_rank": "Bulwark", "source": "auto",
                 "changed_at": NU.isoformat()}]
    def recente_meldingen(self, limiet=50):
        return [{"kind": "level_99", "dedupe_key": "99:x", "payload": {"rsn": "Anna"}, "posted": True,
                 "created_at": NU.isoformat()}]
    def sync_runs(self, limiet=20):
        return [{"started_at": NU.isoformat(), "kind": "wom_sync", "status": "ok", "details": {"nieuw": 1}}]


@pytest.fixture()
def nep(monkeypatch):
    for k, v in {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_KEY": "s",
                 "SUPABASE_ANON_KEY": "a", "DASHBOARD_ADMIN_EMAILS": "baas@example.com"}.items():
        monkeypatch.setenv(k, v)
    repo = NepRepo()
    import dashboard.gedeeld as gedeeld
    gedeeld.config.clear()
    gedeeld.repo.clear()
    monkeypatch.setattr("dashboard.data.DashboardRepo.verbind", classmethod(lambda cls, *a: repo))
    return repo


def _pagina(naam: str) -> AppTest:
    at = AppTest.from_string(f"from dashboard.paginas import {naam}\n{naam}.toon()", default_timeout=10)
    at.session_state["gebruiker"] = "baas@example.com"
    return at


def test_parse_beheerders():
    assert parse_beheerders(" A@x.nl, ,b@y.nl ") == frozenset({"a@x.nl", "b@y.nl"})
    assert parse_beheerders(None) == frozenset()


def test_zonder_login_alleen_inlogscherm(nep):
    at = AppTest.from_file("../dashboard/app.py", default_timeout=10).run()
    assert not at.exception
    assert at.title[0].value == "🛡️ VvV-bot beheer"
    assert len(at.text_input) == 2  # e-mail en wachtwoord, verder niets
    # Adres buiten de beheerderslijst: geweigerd zonder netwerkverkeer.
    at.text_input[0].input("vreemde@example.com")
    at.text_input[1].input("geheim")
    at.button[0].click().run()
    assert "Inloggen mislukt" in at.error[0].value
    assert "gebruiker" not in at.session_state


@pytest.mark.parametrize("naam", ["overzicht", "events", "winnaars", "teksten", "instellingen", "logboek"])
def test_paginas_laden_zonder_fouten(nep, naam):
    at = _pagina(naam).run()
    assert not at.exception, at.exception


def test_event_aanmaken_vanuit_dashboard(nep):
    at = _pagina("events").run()
    at.text_input[0].input("Zulrah-week")
    at.button[0].click().run()
    assert not at.exception
    assert nep.events_ and nep.events_[0]["bron"] == "dashboard"
    assert nep.events_[0]["metric"] == "abyssal_sire" and nep.events_[0]["status"] == "gepland"
    assert nep.events_[0]["created_by"] == "dashboard:baas@example.com"
    assert any("Event aangemaakt" in r for r in nep.log)


def test_event_zonder_titel_geweigerd(nep):
    at = _pagina("events").run()
    at.button[0].click().run()
    assert not nep.events_
    assert "titel" in at.error[0].value


def test_tekst_opslaan(nep):
    at = _pagina("teksten").run()
    at.text_area[0].input("Hoi {naam}!")
    at.button[0].click().run()
    assert not at.exception
    assert nep.teksten_["welkom_dm"]["inhoud"] == "Hoi {naam}!"


def test_functie_uitzetten(nep):
    at = _pagina("instellingen").run()
    welkom = next(t for t in at.toggle if "Welkomstbericht" in t.label)
    welkom.set_value(False)
    at.button[0].click().run()
    assert not at.exception
    assert nep.inst["feature_welkom"] is False
