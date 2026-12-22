"""Events-cog: live top 10 kost één WOM-verzoek per ronde en per event; losse events zonder boss kosten er geen."""

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from src.cogs.events import Events
from src.services.instellingen import Instellingen
from src.services.wom_client import WomGain

NU = datetime.now(timezone.utc)
RIJ = {"id": "e1", "type": "BOTW", "title": "Zulrah", "metric": "zulrah", "status": "actief",
       "starts_at": (NU - timedelta(days=1)).isoformat(), "ends_at": (NU + timedelta(days=6)).isoformat(),
       "prijzen": ["10M"], "stand_bijgewerkt_op": None}


class NepWom:
    def __init__(self):
        self.vragen: list[tuple[str, int | None]] = []

    async def groep_gains(self, _groep, metric, _start, _eind, max_aantal=None):
        self.vragen.append((metric, max_aantal))
        return [WomGain(1, "Anna", 12), WomGain(2, "Bob", 0), WomGain(3, "Cas", 30)]


class NepRepo:
    def __init__(self):
        self.bijgewerkt: list[dict] = []
        self.logs: list[str] = []      # dashboard-logboek
        self.staff: list[str] = []     # #bot-logs in Discord

    async def log(self, tekst, niveau="info"):
        self.logs.append(tekst)

    async def event(self, _id):
        return dict(RIJ)

    async def werk_event_bij(self, _id, velden):
        self.bijgewerkt.append(velden)


class NepBericht:
    def __init__(self):
        self.id, self.channel, self.gepind = 99, SimpleNamespace(id=5), False

    async def pin(self, reason=None):
        self.gepind = True


def maak_cog():
    repo, wom, gestuurd = NepRepo(), NepWom(), []

    async def stuur(soort, inhoud=None, embed=None, instellingen=None):
        gestuurd.append(embed)
        return NepBericht()

    async def log_staff(tekst, inst=None, niveau="info"):
        repo.staff.append(tekst)

    cog = Events.__new__(Events)  # zonder de taakloop te starten
    cog.bot = SimpleNamespace(repo=repo, wom=wom, stuur=stuur, log_staff=log_staff)
    cog._standen = {}
    return cog, repo, wom, gestuurd


def test_live_top_een_verzoek_en_bericht_met_alleen_leden_met_kc():
    cog, repo, wom, gestuurd = maak_cog()
    inst = Instellingen()

    async def run():
        await cog._ververs_live(dict(RIJ), inst, NU)
        # Meteen daarna een tussenstand: hergebruikt de stand, geen tweede verzoek.
        await cog._feiten(cog_event(), inst, eindstand=False)
    asyncio.run(run())

    assert wom.vragen == [("zulrah", 50)]
    e = gestuurd[0]
    assert e.title == "📊 Live top 2 · Zulrah"
    assert "Cas — 30 kc" in e.description and "Bob" not in e.description
    assert any(f.name == "🎁 Prijzen" for f in e.fields)
    opgeslagen = repo.bijgewerkt[-1]
    assert [r["rsn"] for r in opgeslagen["live_stand"]["regels"]] == ["Cas", "Anna"]
    assert opgeslagen["stand_bericht_id"] == "99"


def test_live_top_wacht_op_interval():
    cog, _repo, wom, _ = maak_cog()
    rij = {**RIJ, "stand_bijgewerkt_op": (NU - timedelta(minutes=30)).isoformat()}
    asyncio.run(cog._ververs_live(rij, Instellingen(), NU))
    assert wom.vragen == []


def cog_event():
    from src.db.repository import event_uit_rij
    return event_uit_rij(RIJ)


class LosRepo(NepRepo):
    def __init__(self):
        super().__init__()
        self.sleutels: set[str] = set()

    async def gelogde_sleutels(self, _prefix):
        return set(self.sleutels)

    async def claim_melding(self, _soort, sleutel, **_kw):
        self.sleutels.add(sleutel)
        return True

    async def bevestig_melding(self, *_a):
        pass


def test_los_event_zonder_boss_vraagt_nooit_wom_en_sluit_zichzelf_af():
    from src.db.repository import event_uit_rij

    cog, _repo, wom, gestuurd = maak_cog()
    repo = cog.bot.repo = LosRepo()
    inst = Instellingen()
    los = {**RIJ, "type": "LOS", "title": "Verstoppertje", "metric": "", "status": "gepland",
           "starts_at": (NU + timedelta(minutes=30)).isoformat(), "ends_at": (NU + timedelta(hours=2)).isoformat()}
    repo.sleutels.add("event:e1:aankondiging")

    async def ronde(rij, nu):
        await cog._verwerk(event_uit_rij(rij), inst, nu)
        await cog._ververs_live(rij, inst, nu)

    async def run():
        await ronde(los, NU)                                                      # herinnering
        await ronde(los, NU + timedelta(minutes=31))                              # begint
        await ronde({**los, "status": "actief"}, NU + timedelta(minutes=90))      # geen eindsprint
        await ronde({**los, "status": "actief"}, NU + timedelta(hours=3))         # voorbij, geen uitslag
    asyncio.run(run())

    assert wom.vragen == []
    assert len(gestuurd) == 1
    assert repo.bijgewerkt == [{"status": "actief"}, {"status": "afgelopen"}]
