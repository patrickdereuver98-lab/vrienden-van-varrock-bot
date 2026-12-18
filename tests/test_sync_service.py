"""Tests voor de ledensync met WOM: koppelen, nieuwe leden, vertrek en terugkeer."""

import asyncio

from src.services.sync_service import mag_vertrek_markeren, sync_leden
from src.services.wom_client import WomLid


class NepWom:
    def __init__(self, leden): self.leden = leden
    async def groepsleden(self, group_id): return self.leden


class NepRepo:
    def __init__(self, leden): self.leden, self.lid_updates, self.acc_updates, self.nieuw = leden, {}, {}, []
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
    from src.services.sync_service import (LedenSyncResultaat, LevelSyncResultaat, NieuweMijlpaal,
                                           sync_samenvatting)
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
