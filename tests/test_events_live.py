"""Events-cog: live top 10 kost één WOM-verzoek per ronde en per event, en voorstellen komen vanzelf."""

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
        self.concepten: list[dict] = []
        self.logs: list[str] = []      # dashboard-logboek
        self.staff: list[str] = []     # #bot-logs in Discord

    async def log(self, tekst, niveau="info"):
        self.logs.append(tekst)

    async def event(self, _id):
        return dict(RIJ)

    async def werk_event_bij(self, _id, velden):
        self.bijgewerkt.append(velden)

    async def open_concept_soorten(self):
        return {c["type"] for c in self.concepten}

    async def concept_geschiedenis(self, type_):
        return ([{"metric": "zulrah", "starts_at": RIJ["starts_at"], "ends_at": RIJ["ends_at"], "status": "actief"}]
                if type_ == "BOTW" else []), []

    async def maak_concept(self, velden):
        self.concepten.append(velden)
        return True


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
    cog._standen, cog._concepten_gecheckt = {}, None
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


def test_voorstellen_per_soort_en_niet_dubbel():
    cog, repo, wom, _ = maak_cog()
    inst = Instellingen()
    asyncio.run(cog._vul_concepten(inst, NU))
    assert sorted(c["type"] for c in repo.concepten) == ["BOTW", "SOTW"]
    botw = next(c for c in repo.concepten if c["type"] == "BOTW")
    assert botw["metric"] != "zulrah" and botw["starts_at"] == datetime.fromisoformat(RIJ["ends_at"]).isoformat()
    assert botw["prijzen"] == ["10M gp", "5M gp", "2M gp"]
    assert wom.vragen == [] and len(repo.logs) == 2
    assert repo.staff == []  # voorstellen alleen in het dashboard, niet in Discord
    cog._concepten_gecheckt = None
    asyncio.run(cog._vul_concepten(inst, NU))
    assert len(repo.concepten) == 2  # al een open voorstel per soort


def cog_event():
    from src.db.repository import event_uit_rij
    return event_uit_rij(RIJ)
