"""Takenwachtrij: opdrachten uit het dashboard worden uitgevoerd en netjes afgerond."""

from types import SimpleNamespace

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
