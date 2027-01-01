"""Tests voor de tijd-gebaseerde rank-logica."""

from datetime import date, timedelta

from src.services.koppel_service import zet_rank
from src.services.rank_engine import (
    LidRankInvoer,
    RankActie,
    RankTier,
    beoordeel_lid,
    na_verlaging,
    verdiende_rank,
    volgende_rank,
)

TIERS = [
    RankTier("Protector", 10, 0, True, False),
    RankTier("Bulwark", 20, 30, True, False),
    RankTier("Justiciar", 30, 90, True, False),
    RankTier("Sentry", 40, 180, True, False),
    RankTier("Guardian", 50, 270, True, False),
    RankTier("Warden", 60, 365, True, False),
    RankTier("Vanguard", 70, 730, True, False),
    RankTier("Templar", 80, 1095, True, True),
    RankTier("Nurse", 110, None, False, True),
    RankTier("Owner", 200, None, False, True),
]
VANDAAG = date(2026, 12, 15)


def lid(rank, dagen, **kw):
    joined = None if dagen is None else VANDAAG - timedelta(days=dagen)
    return LidRankInvoer("m1", rank, joined, **kw)


def test_promotie_na_30_dagen():
    b = beoordeel_lid(lid("Protector", 30), TIERS, VANDAAG)
    assert b.actie == RankActie.PROMOVEREN
    assert (b.van_rank, b.naar_rank, b.dagen_in_clan) == ("Protector", "Bulwark", 30)


def test_geen_promotie_een_dag_te_vroeg():
    assert beoordeel_lid(lid("Protector", 29), TIERS, VANDAAG).actie == RankActie.GEEN


def test_springt_direct_naar_verdiende_rank():
    b = beoordeel_lid(lid("Bulwark", 784), TIERS, VANDAAG)
    assert b.naar_rank == "Vanguard"


def test_vanguard_naar_templar_na_1095_dagen():
    assert beoordeel_lid(lid("Vanguard", 1095), TIERS, VANDAAG).naar_rank == "Templar"


def test_templar_is_eindpunt():
    assert beoordeel_lid(lid("Templar", 5000), TIERS, VANDAAG).actie == RankActie.GEEN


def test_speciale_rank_wordt_niet_aangeraakt():
    b = beoordeel_lid(lid("Nurse", 3000), TIERS, VANDAAG)
    assert b.actie == RankActie.GEEN and "speciale" in b.reden


def test_nooit_downgraden():
    b = beoordeel_lid(lid("Warden", 10), TIERS, VANDAAG)
    assert b.actie == RankActie.GEEN and "downgraden" in b.reden


def test_onbekende_joindatum_geen_crash():
    b = beoordeel_lid(lid("Bulwark", None), TIERS, VANDAAG)
    assert b.actie == RankActie.GEEN and "onbekend" in b.reden


def test_verlaten_lid_wordt_overgeslagen():
    assert beoordeel_lid(lid("Protector", 400, status="verlaten"), TIERS, VANDAAG).actie == RankActie.GEEN


def test_manual_override_blokkeert():
    assert beoordeel_lid(lid("Protector", 400, manual_override=True), TIERS, VANDAAG).actie == RankActie.GEEN


def test_te_hoge_rank_wacht_tot_ingehaald():
    # Sentry met 32 dagen: te hoog, geen actie
    assert beoordeel_lid(lid("Sentry", 32, skip_auto_rank_until_eligible=True), TIERS, VANDAAG).actie == RankActie.GEEN
    # Precies ingehaald: vlag mag weg, geen promotie
    b = beoordeel_lid(lid("Sentry", 200, skip_auto_rank_until_eligible=True), TIERS, VANDAAG)
    assert b.actie == RankActie.VLAG_OPHEFFEN and b.vlag_opheffen
    # Voorbij: promotie en vlag weg
    b = beoordeel_lid(lid("Sentry", 280, skip_auto_rank_until_eligible=True), TIERS, VANDAAG)
    assert b.actie == RankActie.PROMOVEREN and b.naar_rank == "Guardian" and b.vlag_opheffen


def test_koppeling_nodig_krijgt_wel_rankmelding():
    assert beoordeel_lid(lid("Protector", 40, status="koppeling_nodig"), TIERS, VANDAAG).actie == RankActie.PROMOVEREN


def test_verdiende_en_volgende_rank():
    assert verdiende_rank(365, TIERS).name == "Warden"
    assert verdiende_rank(0, TIERS).name == "Protector"
    volgende, dagen = volgende_rank("Warden", TIERS)
    assert volgende.name == "Vanguard" and dagen == 730
    assert volgende_rank("Templar", TIERS) == (None, None)
    assert volgende_rank("Nurse", TIERS) == (None, None)


def test_volgende_rankup_datum():
    from src.services.rank_engine import volgende_rankup
    lid = LidRankInvoer("m1", "Protector", date(2026, 12, 1))
    tier, datum = volgende_rankup(lid, TIERS)
    assert tier.name == "Bulwark" and datum == date(2026, 12, 31)
    assert volgende_rankup(LidRankInvoer("m1", "Protector", None), TIERS) is None
    # Achterstand: met `vandaag` de hoogste verdiende rank, niet de eerstvolgende trede.
    achter = LidRankInvoer("m1", "Protector", date(2024, 1, 1))
    tier, _ = volgende_rankup(achter, TIERS, date(2026, 12, 1))
    assert tier.name == beoordeel_lid(achter, TIERS, date(2026, 12, 1)).naar_rank
    assert volgende_rankup(LidRankInvoer("m1", "Templar", date(2020, 1, 1)), TIERS) is None
    assert volgende_rankup(LidRankInvoer("m1", "Protector", date(2026, 1, 1), manual_override=True), TIERS) is None


def test_na_verlaging_zelfde_als_in_het_dashboard():
    tiers = [RankTier("A", 1, 0, True, False), RankTier("B", 2, 100, True, False), RankTier("C", 3, 200, True, False),
             RankTier("Staf", 4, None, False, True)]
    # 150 dagen: B is al verdiend (blijft bezet), C en Staf nog niet.
    assert na_verlaging("m", tiers, "A", 150) == (["rank_up:m:C", "rank_up:m:Staf"], ["rank_up:m:B"])
    assert na_verlaging("m", tiers, "C", None) == (["rank_up:m:Staf"], [])


async def test_zetrank_ruimt_alleen_na_een_verlaging():
    tiers, gedaan = [RankTier("A", 1, 0, True, False), RankTier("B", 2, 100, True, False)], []

    class Repo:
        rank = "B"
        async def account_op_rsn(self, _n):
            return {"rsn": "Piet", "member_id": "m", "members": {"current_rank": self.rank,
                                                                   "joined_clan_at": "2026-01-01"}}
        async def rank_tiers(self): return tiers
        async def ruim_na_verlaging(self, *a): gedaan.append(a)
        async def werk_lid_bij(self, *_a): pass
        async def log_rank_wijziging(self, *_a): pass
    repo = Repo()
    uitkomst = await zet_rank(repo, "Piet", "a", False, "staff", date(2026, 12, 28))
    assert (uitkomst.lid, uitkomst.van) == ("m", "B") and gedaan == [("m", "A", [], ["rank_up:m:B"])]
    repo.rank = "A"
    await zet_rank(repo, "Piet", "B", False, "staff", date(2026, 12, 28))
    assert len(gedaan) == 1
