"""Tests voor de ledensync met WOM: koppelen, nieuwe leden, vertrek en terugkeer."""

import asyncio
from datetime import datetime, timezone

from src.services.sync_service import (
    mag_vertrek_markeren,
    naam_sleutel,
    sync_leden,
    wom_naamwijzigingen_rijen,
)
from src.services.wom_client import WomFout, WomLid, WomNaamwijziging


class NepWom:
    def __init__(self, leden, wijzigingen=(), fout=False):
        self.leden, self.wijzigingen, self.fout, self.gevraagd = leden, list(wijzigingen), fout, []
    async def groepsleden(self, group_id): return self.leden
    async def groep_naamwijzigingen(self, group_id, max_aantal=50):
        self.gevraagd.append(max_aantal)
        if self.fout:
            raise WomFout("WOM plat")
        return self.wijzigingen


class NepRepo:
    def __init__(self, leden, had_historie=False):
        self.leden, self.lid_updates, self.acc_updates, self.nieuw = leden, {}, {}, []
        self.namen, self.instellingen = [], {"naamgeschiedenis_geladen": True} if had_historie else {}
    async def instelling(self, key): return self.instellingen.get(key)
    async def zet_instelling(self, key, value): self.instellingen[key] = value
    async def sla_naamwijzigingen_op(self, rijen): self.namen.extend(rijen)
    async def alle_leden(self): return self.leden
    async def werk_lid_bij(self, member_id, velden): self.lid_updates.setdefault(member_id, {}).update(velden)
    async def werk_account_bij(self, account_id, velden): self.acc_updates.setdefault(account_id, {}).update(velden)
    async def maak_lid(self, velden):
        self.nieuw.append(velden)
        return {"id": f"nieuw{len(self.nieuw)}"}
    async def maak_account(self, velden): return {"id": f"acc-{velden['rsn']}", **velden}


def _lid(i, rsn, status="actief", wom_id=None, discord_id=None):
    return {"id": f"m{i}", "status": status, "discord_id": discord_id, "member_accounts": [
        {"id": f"a{i}", "member_id": f"m{i}", "rsn": rsn, "rsn_normalized": rsn.lower(),
         "wom_player_id": wom_id, "is_primary": True}]}


def _wom(pid, naam): return WomLid(pid, naam.lower(), naam, "protector", None)


def test_mag_vertrek_markeren():
    assert mag_vertrek_markeren(100, 5, 95)
    assert not mag_vertrek_markeren(100, 30, 70)   # te veel tegelijk: verdacht
    assert not mag_vertrek_markeren(100, 5, 0)     # WOM gaf niets terug
    assert not mag_vertrek_markeren(100, 0, 100)
    assert mag_vertrek_markeren(2, 1, 1)           # kleine clan: minimaal 1 toegestaan


def test_vertrek_en_terugkeer():
    leden = [_lid(i, f"Speler{i}", wom_id=i) for i in range(1, 9)]
    leden.append(_lid(9, "Oudlid", status="verlaten", wom_id=9, discord_id="123"))
    wom = [_wom(i, f"Speler{i}") for i in range(1, 8)] + [_wom(9, "Oudlid")]  # Speler8 weg, Oudlid terug
    repo = NepRepo(leden)
    res = asyncio.run(sync_leden(repo, NepWom(wom), 1, {"Protector"}))
    assert res.niet_meer_in_wom == ["Speler8"]
    assert repo.lid_updates["m8"] == {"status": "verlaten"}
    assert res.teruggekeerd == ["Oudlid"]
    assert repo.lid_updates["m9"] == {"status": "actief"}
    assert not res.vertrek_overgeslagen


def test_massaal_vertrek_wordt_niet_doorgevoerd():
    leden = [_lid(i, f"Speler{i}", wom_id=i) for i in range(1, 11)]
    wom = [_wom(i, f"Speler{i}") for i in range(1, 5)]  # 6 van 10 "weg"
    repo = NepRepo(leden)
    res = asyncio.run(sync_leden(repo, NepWom(wom), 1, {"Protector"}))
    assert len(res.niet_meer_in_wom) == 6 and res.vertrek_overgeslagen
    assert repo.lid_updates == {}


def test_nieuw_lid_en_naamswijziging():
    leden = [_lid(1, "Oudenaam", wom_id=1)]
    repo = NepRepo(leden)
    res = asyncio.run(sync_leden(repo, NepWom([_wom(1, "Nieuwenaam"), _wom(2, "Nieuweling")]), 1, {"Protector"}))
    assert repo.acc_updates["a1"] == {"rsn": "Nieuwenaam", "rsn_normalized": "nieuwenaam"}
    assert res.nieuw_aangemaakt == ["Nieuweling"]
    assert repo.nieuw[0]["status"] == "koppeling_nodig" and repo.nieuw[0]["current_rank"] == "Protector"


def test_sync_samenvatting_zonder_nieuws_is_kort_en_stil():
    from src.services.sync_service import LedenSyncResultaat, LevelSyncResultaat, sync_samenvatting
    tekst, nieuws = sync_samenvatting(LedenSyncResultaat(wom_leden=343), LevelSyncResultaat(accounts_bijgewerkt=343))
    assert not nieuws
    assert tekst == "WOM-sync: 343 leden, niets nieuws."


def test_sync_samenvatting_met_nieuws():
    from src.services.progression_engine import Mijlpaal
    from src.services.sync_service import LedenSyncResultaat, LevelSyncResultaat, NieuweMijlpaal, sync_samenvatting
    leden = LedenSyncResultaat(wom_leden=343, nieuw_aangemaakt=["Fiaresu"], teruggekeerd=["Oud Lid"])
    m = Mijlpaal("a1", "level_99", "mining", 1)
    levels = LevelSyncResultaat(nieuwe_mijlpalen=[NieuweMijlpaal(m, "Barteman1993", "m1", None)])
    tekst, nieuws = sync_samenvatting(leden, levels)
    assert nieuws
    assert "Nieuw in de clan (nog koppelen): Fiaresu" in tekst
    assert "Weer terug in de clan: Oud Lid" in tekst
    assert "Nieuwe 99/max: Barteman1993" in tekst
    assert "zonder melding" not in tekst


def test_sync_samenvatting_kapt_lange_lijsten_af():
    from src.services.sync_service import LedenSyncResultaat, LevelSyncResultaat, sync_samenvatting
    namen = [f"lid{i}" for i in range(25)]
    tekst, _ = sync_samenvatting(LedenSyncResultaat(wom_leden=25, nieuw_aangemaakt=namen), LevelSyncResultaat())
    assert "lid19 en nog 5" in tekst and "lid20" not in tekst


def test_naamswijziging_komt_in_de_historie():
    repo = NepRepo([_lid(1, "Oudenaam", wom_id=1)])
    res = asyncio.run(sync_leden(repo, NepWom([_wom(1, "Nieuwenaam")]), 1, {"Protector"}))
    assert res.naamwijzigingen == [("Oudenaam", "Nieuwenaam")]
    rij = repo.namen[0]
    assert len(repo.namen) == 1 and rij["gewijzigd_op"] and rij["wom_id"] is None
    assert {k: rij[k] for k in ("member_id", "account_id", "oude_rsn", "nieuwe_rsn", "bron", "sleutel")} == {
        "member_id": "m1", "account_id": "a1", "oude_rsn": "Oudenaam", "nieuwe_rsn": "Nieuwenaam",
        "bron": "sync", "sleutel": "m1:oudenaam>nieuwenaam"}


def test_wom_naamgeschiedenis_eerst_alles_daarna_alleen_nieuwste():
    op = datetime(2026, 5, 1, tzinfo=timezone.utc)
    wom_wijz = [WomNaamwijziging(7, 1, "Heel Oud", "Speler1", op), WomNaamwijziging(8, 99, "Vreemde", "Ander", op)]
    repo = NepRepo([_lid(1, "Speler1", wom_id=1)])
    wom = NepWom([_wom(1, "Speler1")], wom_wijz)
    asyncio.run(sync_leden(repo, wom, 1, {"Protector"}))
    assert wom.gevraagd == [500]  # eerste keer: geschiedenis ophalen
    assert repo.instellingen["naamgeschiedenis_geladen"] is True  # daarna nooit meer 500
    assert [(r["oude_rsn"], r["wom_id"], r["bron"]) for r in repo.namen] == [("Heel Oud", 7, "wom")]
    assert repo.namen[0]["gewijzigd_op"] == op.isoformat()

    repo2 = NepRepo([_lid(1, "Speler1", wom_id=1)], had_historie=True)
    wom2 = NepWom([_wom(1, "Speler1")])
    asyncio.run(sync_leden(repo2, wom2, 1, {"Protector"}))
    assert wom2.gevraagd == [50]


def test_wom_storing_bij_naamgeschiedenis_breekt_de_sync_niet():
    repo = NepRepo([_lid(1, "Speler1", wom_id=1)])
    res = asyncio.run(sync_leden(repo, NepWom([_wom(1, "Speler1")], fout=True), 1, {"Protector"}))
    assert res.wom_leden == 1 and repo.namen == []


def test_naam_sleutel_normaliseert_en_hoofdletters_tellen_niet():
    assert naam_sleutel("m1", "Oude Naam", "nieuwe_naam") == "m1:oude naam>nieuwe naam"
    acc = {"id": "a1", "member_id": "m1"}
    rijen = wom_naamwijzigingen_rijen([WomNaamwijziging(1, 5, "speler een", "Speler_Een", None)], {5: acc})
    assert rijen == []


def test_sync_samenvatting_noemt_nieuwe_namen():
    from src.services.sync_service import LedenSyncResultaat, LevelSyncResultaat, sync_samenvatting
    tekst, _ = sync_samenvatting(LedenSyncResultaat(wom_leden=3, naamwijzigingen=[("A", "B")]), LevelSyncResultaat())
    assert "Nieuwe naam: A → B" in tekst


def test_databasefout_bij_naamhistorie_breekt_de_sync_niet():
    class KapotteRepo(NepRepo):
        async def sla_naamwijzigingen_op(self, rijen): raise RuntimeError("tabel bestaat niet")
    repo = KapotteRepo([_lid(1, "Oudenaam", wom_id=1)])
    wom = NepWom([_wom(1, "Nieuwenaam")], [WomNaamwijziging(3, 1, "Oudenaam", "Nieuwenaam", None)])
    res = asyncio.run(sync_leden(repo, wom, 1, {"Protector"}))
    assert res.naamwijzigingen == [("Oudenaam", "Nieuwenaam")]
    assert repo.acc_updates["a1"]["rsn"] == "Nieuwenaam"
