"""Takenwachtrij: opdrachten uit het dashboard worden uitgevoerd en netjes afgerond."""

from datetime import datetime, timezone
from types import SimpleNamespace

import discord

from src.cogs.taken import Taken


class NepRepo:
    def __init__(self, opdrachten=None, claim_lukt=True):
        self.opdrachten = opdrachten or []
        self.claim_lukt = claim_lukt
        self.afgerond: list[tuple[int, bool, str]] = []
        self.logs: list[tuple[str, str]] = []
        self.hartslagen: list[dict] = []
        self.hersteld = 0

    async def herstel_hangende_opdrachten(self):
        self.hersteld += 1

    async def hartslag(self, velden):
        self.hartslagen.append(velden)

    async def wachtende_opdrachten(self):
        return self.opdrachten

    async def claim_opdracht(self, _id):
        return self.claim_lukt

    async def rond_opdracht_af(self, opdracht_id, ok, resultaat):
        self.afgerond.append((opdracht_id, ok, resultaat))

    async def log(self, bericht, niveau="info", door=None, actie=None):
        self.logs.append((bericht, niveau, door, actie))

    async def meldingen(self, ids):
        return [{"id": i, "channel_id": None, "message_id": None} for i in ids]

    concepten: dict = {}
    events: dict = {}
    voorbeelden: list = []

    async def ai_voorbeelden(self):
        return self.voorbeelden

    async def ai_concept(self, cid):
        return self.concepten.get(cid)

    async def werk_ai_concept_bij(self, cid, velden, alleen_als=None):
        if alleen_als is None or self.concepten[cid]["status"] == alleen_als:
            self.concepten[cid] = {**self.concepten[cid], **velden}

    async def event(self, eid):
        return self.events.get(eid)


class NepProgressie:
    async def volledige_sync(self, _inst):
        return "12 leden bijgewerkt."

    async def rankcheck(self, _inst):
        raise RuntimeError("WOM niet bereikbaar")

    async def zet_rol_voor_lid(self, member_id, van, _inst):
        return f"rol {member_id} van {van}"


toegepast: list[bool] = []


def maak_taken(repo, progressie=None, stuur_resultaat=None):
    async def instellingen():
        return SimpleNamespace()

    async def sync_commands():
        return 9

    async def stuur(*_a, **_k):
        return stuur_resultaat

    async def pas_identiteit_toe(_inst):
        toegepast.append(True)

    async def bewaar_ai_gebruik():
        return None

    bot = SimpleNamespace(
        repo=repo, instellingen=instellingen, pas_identiteit_toe=pas_identiteit_toe,
        bewaar_ai_gebruik=bewaar_ai_gebruik,
        sync_commands=sync_commands, stuur=stuur,
        get_cog=lambda naam: progressie if naam == "Progressie" else None,
        guild=lambda: SimpleNamespace(name="VvV", id=111), latency=float("nan"),
        application_id=222, guilds=[SimpleNamespace(name="VvV", id=111), SimpleNamespace(name="Test", id=333)],
        gestart_op=SimpleNamespace(isoformat=lambda: "2026-12-17T12:00:00+00:00"),
        gemini=SimpleNamespace(actief=False), config=SimpleNamespace(wom_api_key=None),
        tree=SimpleNamespace(get_commands=lambda: [1, 2, 3]),
    )
    taken = Taken.__new__(Taken)  # zonder de lus te starten
    taken.bot = bot
    taken._hersteld = False
    taken._voorbeelden_op = None
    return taken


async def test_ronde_herstelt_eenmalig_en_voert_opdracht_uit():
    repo = NepRepo([{"id": 1, "soort": "wom_sync", "aangevraagd_door": "patrick"}])
    taken = maak_taken(repo, NepProgressie())
    await Taken.ronde.coro(taken)
    await Taken.ronde.coro(taken)
    assert repo.hersteld == 1
    assert toegepast  # prefix/bijnaam worden elke ronde doorgevoerd
    assert repo.hartslagen[0]["latency_ms"] is None  # NaN-latency wordt geen kapotte waarde
    assert repo.hartslagen[0]["aantal_commands"] == 3
    # Voor de knop 'Bot toevoegen': app-id en servers als tekst (Discord-id's passen niet in JS-getallen).
    assert repo.hartslagen[0]["application_id"] == "222"
    assert repo.hartslagen[0]["guild_id"] == "111"
    assert repo.hartslagen[0]["servers"] == [{"id": "111", "naam": "VvV"}, {"id": "333", "naam": "Test"}]
    assert repo.afgerond[0] == (1, True, "12 leden bijgewerkt.")
    assert repo.logs[0][1:] == ("info", "patrick", "taak.wom_sync")


async def test_mislukte_opdracht_wordt_fout_met_reden():
    repo = NepRepo()
    taken = maak_taken(repo, NepProgressie())
    await taken._voer_uit({"id": 2, "soort": "rankcheck"})
    assert repo.afgerond == [(2, False, "Mislukt: WOM niet bereikbaar")]
    assert repo.logs[0][1] == "fout"


async def test_niet_geclaimde_opdracht_wordt_overgeslagen():
    repo = NepRepo([{"id": 3, "soort": "wom_sync"}], claim_lukt=False)
    taken = maak_taken(repo, NepProgressie())
    await Taken.ronde.coro(taken)
    assert repo.afgerond == []


async def test_zonder_progressie_module_duidelijke_fout():
    repo = NepRepo()
    taken = maak_taken(repo, progressie=None)
    await taken._voer_uit({"id": 4, "soort": "wom_sync"})
    assert repo.afgerond[0][1] is False and "progressie" in repo.afgerond[0][2]


async def test_commands_sync_en_testbericht():
    repo = NepRepo()
    kanaal = SimpleNamespace(channel=SimpleNamespace(name="bot-logs"))
    taken = maak_taken(repo, stuur_resultaat=kanaal)
    await taken._voer_uit({"id": 5, "soort": "commands_sync"})
    await taken._voer_uit({"id": 6, "soort": "test_bericht"})
    assert repo.afgerond[0] == (5, True, "9 slash-commands geregistreerd.")
    assert repo.afgerond[1] == (6, True, "Verstuurd naar #bot-logs.")


async def test_testbericht_zonder_kanaal_en_onbekende_soort_mislukken():
    repo = NepRepo()
    taken = maak_taken(repo, stuur_resultaat=None)
    await taken._voer_uit({"id": 7, "soort": "test_bericht"})
    await taken._voer_uit({"id": 8, "soort": "iets_raars"})
    assert [a[1] for a in repo.afgerond] == [False, False]
    assert "bot-logs" in repo.afgerond[0][2] and "iets_raars" in repo.afgerond[1][2]


async def test_rol_sync_uit_dashboard():
    repo = NepRepo()
    taken = maak_taken(repo, NepProgressie())
    await taken._voer_uit({"id": 5, "soort": "rol_sync", "payload": {"member_id": "abc", "van": "Guardian"}})
    assert repo.afgerond == [(5, True, "rol abc van Guardian")]
async def test_rank_vinken_zonder_bericht_telt_niet():
    repo = NepRepo()
    taken = maak_taken(repo, NepProgressie())
    await taken._voer_uit({"id": 6, "soort": "rank_vinken", "payload": {"ids": [1, 2]}})
    assert repo.afgerond == [(6, True, "2 rank-ups afgevinkt, ✅ gezet onder 0 Discord-bericht(en).")]


# ---------------------------------------------------------------- AI-concepten

EVENT = {"id": "e1", "type": "BOTW", "title": "Zulrah", "metric": "zulrah", "status": "actief",
         "starts_at": "2026-12-18T19:00:00+00:00", "ends_at": "2026-12-25T19:00:00+00:00", "prijzen": []}


class NepEvents:
    def __init__(self, tekst="Laatste dag Zulrah!", ai=True):
        self.tekst, self.ai = tekst, ai
        self.geplaatst: list[str | None] = []

    async def schrijf_concept(self, ev, wens, inst):
        return self.tekst, self.ai

    async def plaats_bericht(self, ev, wens, inst, tekst=None):
        self.geplaatst.append(tekst)
        return SimpleNamespace(id=99, channel=SimpleNamespace(name="events"))


def concept_taken(concept, events=None, voorbeelden=()):
    repo = NepRepo()
    repo.concepten = {"c1": dict(concept)}
    repo.events = {"e1": dict(EVENT)}
    repo.voorbeelden = list(voorbeelden)
    taken = maak_taken(repo)
    nep = events or NepEvents()
    taken.bot.get_cog = lambda naam: nep if naam == "Events" else None
    return taken, repo, nep


async def test_concept_schrijven_komt_in_dashboard_en_niet_in_discord():
    taken, repo, events = concept_taken({"id": "c1", "event_id": "e1", "status": "schrijven", "wens": "grappig"},
                                        voorbeelden=[{"soort": "aankondiging", "tekst": "Onze stijl", "actief": True}])
    await taken._voer_uit({"id": 10, "soort": "ai_concept", "payload": {"concept_id": "c1"}})
    c = repo.concepten["c1"]
    assert c["status"] == "klaar" and c["tekst"] == c["ai_tekst"] == "Laatste dag Zulrah!" and c["fout"] is None
    assert events.geplaatst == []  # nog niets in Discord
    assert [v.tekst for v in taken.bot.gemini.voorbeelden] == ["Onze stijl"]  # meteen ververst


async def test_concept_zonder_ai_meldt_vaste_tekst():
    taken, repo, _ = concept_taken({"id": "c1", "event_id": "e1", "status": "schrijven"},
                                   events=NepEvents("Vaste tekst", ai=False))
    await taken._voer_uit({"id": 11, "soort": "ai_concept", "payload": {"concept_id": "c1"}})
    assert repo.concepten["c1"]["status"] == "klaar" and "vaste tekst" in repo.concepten["c1"]["fout"]


async def test_plaatsen_gebruikt_precies_de_tekst_van_staff():
    taken, repo, events = concept_taken({"id": "c1", "event_id": "e1", "status": "plaatsen",
                                         "ai_tekst": "AI", "tekst": "Door staff aangepast"})
    await taken._voer_uit({"id": 12, "soort": "event_bericht", "payload": {"concept_id": "c1"}})
    assert events.geplaatst == ["Door staff aangepast"]
    assert repo.concepten["c1"]["status"] == "geplaatst" and repo.concepten["c1"]["bericht_id"] == "99"
    assert repo.afgerond[-1] == (12, True, "Geplaatst in #events.")


async def test_plaatsen_niet_twee_keer_en_niet_bij_afgelopen_event():
    taken, repo, events = concept_taken({"id": "c1", "event_id": "e1", "status": "geplaatst", "tekst": "x"})
    await taken._voer_uit({"id": 13, "soort": "event_bericht", "payload": {"concept_id": "c1"}})
    assert events.geplaatst == []
    repo.concepten["c1"]["status"] = "plaatsen"
    repo.events["e1"]["status"] = "afgelopen"
    await taken._voer_uit({"id": 14, "soort": "event_bericht", "payload": {"concept_id": "c1"}})
    assert events.geplaatst == [] and repo.concepten["c1"]["status"] == "weggegooid"
    assert repo.afgerond[-1][1] is False


async def test_voorbeelden_ophalen_mag_de_ronde_niet_breken():
    repo = NepRepo([{"id": 1, "soort": "wom_sync"}])

    async def stuk():
        raise RuntimeError("tabel bestaat niet")
    repo.ai_voorbeelden = stuk
    taken = maak_taken(repo, NepProgressie())
    taken.bot.gemini.voorbeelden = ["oud"]
    await Taken.ronde.coro(taken)
    assert taken.bot.gemini.voorbeelden == ["oud"] and repo.afgerond[0][1] is True


# ---------------------------------------------------------------- losse berichten en polls met Gemini

class NepSchrijver:
    def __init__(self, tekst="Hoi Vrienden!", ai=True):
        self.uitkomst = (tekst, ai)
        self.vraag: dict = {}

    async def schrijf_bericht(self, invoer, prompts, **extra):
        self.vraag = {"invoer": invoer, **extra}
        return self.uitkomst


def bericht_taken(concept, schrijver):
    taken, repo, _ = concept_taken({"id": "c1", "soort": "bericht", "event_id": None, "status": "schrijven", **concept})

    async def bericht_templates():
        return [{"naam": "p", "soort": "poll", "inhoud": "Stem [Dag]"},
                {"naam": "b", "soort": "bericht", "inhoud": "Hoi"}]

    async def teksten():
        return {}

    repo.bericht_templates = bericht_templates
    taken.bot.teksten = teksten
    taken.bot.gemini = schrijver
    return taken, repo


async def test_los_bericht_wordt_concept_en_krijgt_templates_van_dezelfde_soort():
    schrijver = NepSchrijver()
    taken, repo = bericht_taken({"invoer": {"stemmen": True, "feiten": "x"}}, schrijver)
    await taken._voer_uit({"id": 20, "soort": "ai_concept", "payload": {"concept_id": "c1"}})
    c = repo.concepten["c1"]
    assert (c["status"], c["tekst"], c["ai_tekst"], c["fout"]) == ("klaar", "Hoi Vrienden!", "Hoi Vrienden!", None)
    assert [t.tekst for t in schrijver.vraag["templates"]] == ["Stem [Dag]"]


async def test_mislukt_herschrijven_laat_de_vorige_versie_staan():
    taken, repo = bericht_taken({"invoer": {}, "tekst": "Mijn versie"}, NepSchrijver("Vaste tekst", ai=False))
    await taken._voer_uit({"id": 21, "soort": "ai_concept", "payload": {"concept_id": "c1"}})
    assert repo.concepten["c1"]["tekst"] == "Mijn versie" and "vorige versie" in repo.concepten["c1"]["fout"]


async def test_herstel_laat_concepten_in_de_wachtrij_met_rust():
    """Vroeg staff iets terwijl de bot uit stond, dan moet Gemini dat na de start gewoon schrijven."""
    from src.db.repository import Repository

    stappen = []

    class Vraag:
        def __init__(self, tabel):
            self.tabel, self.not_ = tabel, self

        def __getattr__(self, naam):
            return lambda *a, **k: stappen.append((self.tabel, naam, a)) or self

        async def execute(self):
            return SimpleNamespace(data=[{"payload": {"concept_id": "c1"}}, {"payload": None}])

    repo = Repository.__new__(Repository)
    repo.db = SimpleNamespace(table=Vraag)
    await repo.herstel_hangende_concepten()
    assert ("ai_concepten", "in_", ("id", ["c1"])) in stappen


async def test_kanaal_archiveren_bewaart_datum_namen_en_embeds(monkeypatch):
    class Kanaal:
        name = "evenementen"

        def history(self, limit=None):
            async def berichten():
                embed = SimpleNamespace(title="Uitslag", description=None,
                                        fields=[SimpleNamespace(name="1e", value="<@7>")])
                auteur = SimpleNamespace(display_name="Host", bot=False)
                yield SimpleNamespace(id=1, clean_content="Gefeliciteerd @Mike", embeds=[embed], author=auteur,
                                      attachments=[],
                                      created_at=datetime(2025, 10, 1, tzinfo=timezone.utc), raw_mentions=[42])
                yield SimpleNamespace(id=2, clean_content="", embeds=[], author=auteur, attachments=[],
                                      created_at=datetime(2025, 10, 2, tzinfo=timezone.utc), raw_mentions=[])
            return berichten()

    monkeypatch.setattr(discord, "TextChannel", Kanaal)
    bewaard: list[dict] = []

    async def bewaar(rijen):
        bewaard.extend(rijen)

    async def kanaal(_id):
        return Kanaal()

    taken = Taken.__new__(Taken)
    taken.bot = SimpleNamespace(_kanaal=kanaal, repo=SimpleNamespace(bewaar_archief=bewaar))
    assert await taken._archiveer_kanaal("123") == "1 berichten uit #evenementen bewaard in het archief."
    assert bewaard[0]["tekst"] == "Gefeliciteerd @Mike\nUitslag\n1e: <@7>"
    assert bewaard[0]["genoemd"] == ["42", "7"]
    assert bewaard[0]["geplaatst_op"].startswith("2025-10-01")
