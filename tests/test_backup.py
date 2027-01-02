"""Back-up: wanneer, compleet, opruimen, en de cog die terugleest wat hij bewaarde."""

import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from src.cogs.backup import Backup
from src.services import backup_engine as be

NU = datetime(2026, 12, 28, 3, 30, tzinfo=timezone.utc)  # 04:30 in Amsterdam
SCHEMA = (Path(__file__).parent.parent / "db" / "schema.sql").read_text(encoding="utf-8")


def _leeg(**gevuld):
    return {t: [] for t in be.TABELLEN} | {"members": [{"id": "a"}]} | gevuld


def test_elke_tabel_uit_het_schema_zit_in_de_backup_of_is_bewust_overgeslagen():
    in_schema = re.findall(r"create table if not exists public\.(\w+)", SCHEMA)
    assert set(in_schema) == set(be.TABELLEN) | be.OVERGESLAGEN
    # Ouders eerst: dezelfde volgorde als het schema.
    assert [t for t in in_schema if t in be.TABELLEN] == list(be.TABELLEN)


def test_sleutels_zijn_de_primaire_sleutels():
    for tabel, sleutel in be.TABELLEN.items():
        blok = re.search(rf"create table if not exists public\.{tabel} \((.*?)\n\);", SCHEMA, re.S)[1]
        samen = re.search(r"^\s*primary key \(([^)]+)\)", blok, re.M)
        pk = tuple(k.strip() for k in samen[1].split(",")) if samen \
            else (re.search(r"^\s*(\w+)\s.*primary key", blok, re.M)[1],)
        assert pk == sleutel, tabel


def test_een_keer_per_nacht_vanaf_vier_uur():
    assert be.moet_nu(None, NU - timedelta(hours=2))  # nog nooit een: niet wachten
    gisteren = NU - timedelta(days=1)
    assert be.moet_nu(gisteren, NU)
    assert not be.moet_nu(gisteren, NU - timedelta(hours=1))
    assert not be.moet_nu(NU, NU + timedelta(hours=5))


def test_controle_voor_de_bewaking():
    assert be.controle(False, None, None, NU)[0] is None
    assert be.controle(True, None, None, NU)[0] is None  # net ingesteld
    assert be.controle(True, None, "Mislukt.", NU)[0] is False
    assert be.controle(True, NU - timedelta(hours=30), "Mislukt.", NU)[0] is True  # nog op tijd
    gelukt, tekst = be.controle(True, NU - timedelta(hours=40), "Mislukt.", NU)
    assert gelukt is False and "Mislukt." in tekst


def test_opruimen_na_dertig_dagen_en_vreemde_bestanden_blijven_staan():
    namen = ["database/2026-11-28_0400.json.gz", "database/2026-11-29_0400.json.gz", "database/2026-12-28_0430.json.gz",
             "database/2026-12-28_0400.json.gz", "database/2020-01-01-bewaren.json.gz", "database/oud.txt"]
    assert be.op_te_ruimen(namen, NU) == ["database/2026-11-28_0400.json.gz"]
    assert be.nieuwste(namen) == be.bestandsnaam(NU) == "database/2026-12-28_0430.json.gz"
    assert be.nieuwste([]) is None


def test_gekrompen_ziet_een_lege_database():
    vol = {"members": [0] * 300, "rank_history": [0] * 900, "clanpot_mutaties": [0] * 4}
    assert be.gekrompen(vol, vol) is None
    assert be.gekrompen(vol, vol | {"clanpot_mutaties": []}) is None  # te weinig om iets te zeggen
    # De ledencheck vult members vanzelf weer; de geschiedenis niet.
    assert be.gekrompen(vol, vol | {"rank_history": []}) == "rank_history ging van 900 naar 0 regels"


def test_filter_om_verder_te_lezen_na_een_sleutel():
    assert be.na_sleutel(("id",), {"id": 7}) == 'id.gt."7"'
    assert be.na_sleutel(("a", "b"), {"a": "x", "b": 'Zul "rah", (a)\\'}) == \
        'a.gt."x",and(a.eq."x",b.gt."Zul \\"rah\\", (a)\\\\")'


def test_inpakken_weigert_een_halve_backup():
    with pytest.raises(be.BackupFout, match="ontbreken"):
        be.pak_in({"members": [{"id": 1}]}, NU)
    with pytest.raises(be.BackupFout, match="geen leden"):
        be.pak_in(_leeg(members=[]), NU)
    with pytest.raises(be.BackupFout, match="Dubbele regels gelezen in members"):
        be.pak_in(_leeg(members=[{"id": "a"}, {"id": "a"}]), NU)
    heel = _leeg(bot_texts=[{"key": "x", "inhoud": "Zoë's 🎉"}])
    assert be.pak_uit(be.pak_in(heel, NU)) == heel
    with pytest.raises(be.BackupFout, match="leesbare"):
        be.pak_uit(b"kapot")


def test_herstel_weigert_vreemde_namen():
    with pytest.raises(be.BackupFout, match="Onbekende tabellen"):
        be.herstel_sql({"members; drop table x": []})
    with pytest.raises(be.BackupFout, match="kolomnaam"):
        be.herstel_sql({"members": [{'id") x': 1}]})


def test_herstel_slaat_een_vervallen_kolom_over():
    sql = be.herstel_sql({"members": [{"id": "a", "status": "actief", "maatje_member_id": None}]})
    assert 'insert into public.members ("id", "status") ' in sql


OUD = "database/2026-01-01_0400.json.gz"


class _Opslag:
    def __init__(self, stuk=False, oud=None):
        self.bestanden = {OUD: be.pak_in(oud or _leeg(), NU)}
        self.stuk = stuk

    async def bewaar(self, naam, data):
        self.bestanden[naam] = data[:-20] if self.stuk else data

    async def lees(self, naam):
        return self.bestanden[naam]

    async def namen(self, _voorvoegsel):
        return list(self.bestanden)

    async def verwijder(self, namen):
        for n in namen:
            del self.bestanden[n]


class _Repo:
    def __init__(self):
        self.gelezen, self.instellingen, self.logs = [], {}, []

    async def tabel_inhoud(self, tabel, sleutel):
        self.gelezen.append(tabel)
        return [{"id": "a"}] if tabel == "members" else []

    async def instelling(self, key):
        return self.instellingen.get(key)

    async def zet_instelling(self, key, value):
        self.instellingen[key] = value

    async def log(self, bericht, niveau="info", **_kw):
        self.logs.append((niveau, bericht))


@pytest.fixture
def cog(monkeypatch):
    monkeypatch.setattr("discord.ext.tasks.Loop.start", lambda *_a, **_k: None)

    def maak(opslag):
        return Backup(SimpleNamespace(repo=_Repo()), opslag)
    return maak


async def test_backup_wordt_bewaard_teruggelezen_en_oude_gaat_weg(cog):
    opslag = _Opslag()
    c = cog(opslag)
    await c.ronde.coro(c)
    assert len(opslag.bestanden) == 1 and c.fout is None
    repo = c.bot.repo
    assert repo.gelezen.index("member_accounts") < repo.gelezen.index("members")  # kinderen eerst
    assert repo.instellingen["backup_laatst"]["rijen"] == 1
    json.dumps(repo.instellingen)  # past in jsonb
    await c.ronde.coro(c)
    assert len(repo.gelezen) == len(be.TABELLEN)  # dezelfde dag niet nog eens


async def test_kapotte_backup_telt_niet_en_ruimt_niets_op(cog):
    opslag = _Opslag(stuk=True)
    c = cog(opslag)
    await c.ronde.coro(c)
    assert list(opslag.bestanden) == [OUD]  # de kapotte is weer weg, anders pakt "laatste" die
    assert c.laatste is None and c.controle(NU)[0] is False
    assert c.bot.repo.logs == [("fout", "Back-up mislukt: BackupFout")]


async def test_na_een_lege_database_blijven_de_oude_backups_staan(cog):
    opslag = _Opslag(oud=_leeg(rank_history=[{"id": n} for n in range(50)]))
    c = cog(opslag)
    await c.ronde.coro(c)
    assert OUD in opslag.bestanden and len(opslag.bestanden) == 2 and c.laatste
    gelukt, tekst = c.controle(c.laatste)
    assert gelukt is False and "rank_history ging van 50 naar 0" in tekst


async def test_mislukt_opruimen_heet_geen_mislukte_backup(cog):
    opslag = _Opslag()

    async def mag_niet(_namen):
        raise PermissionError
    opslag.verwijder = mag_niet
    c = cog(opslag)
    await c.ronde.coro(c)
    assert c.fout is None and c.laatste and "opruimen mislukte" in c.controle(c.laatste)[1]


async def test_zonder_bucket_gebeurt_er_niets(cog, monkeypatch):
    for k in ("ENDPOINT", "BUCKET", "KEY_ID", "SECRET"):
        monkeypatch.delenv(f"BACKUP_{k}", raising=False)
    c = cog(None)
    await c.ronde.coro(c)
    assert c.bot.repo.gelezen == [] and c.controle(NU)[0] is None
