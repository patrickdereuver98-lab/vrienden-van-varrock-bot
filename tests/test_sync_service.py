"""Tests voor de ledensync met WOM: koppelen, nieuwe leden, vertrek en terugkeer."""

import asyncio
from datetime import date, datetime, timezone
from types import SimpleNamespace

from src.cogs.progression import SYNC_OPNIEUW, Progressie
from src.services.instellingen import Instellingen
from src.services.rank_engine import RankTier, neem_wom_rank_over, rankup_gegeven
from src.services.sync_service import (
    WomRankResultaat,
    is_ledennieuws,
    leden_details,
    mag_vertrek_markeren,
    naam_sleutel,
    sync_leden,
    verwerk_wom_ranks,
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
        self.open, self.afgevinkt, self.historie, self.claims = [], [], [], []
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
    async def lid(self, member_id): return next(lid for lid in self.leden if lid["id"] == member_id)
    async def claim_melding(self, soort, sleutel, **kw): self.claims.append((sleutel, kw["posted"]))
    net_aangepast = False
    async def rank_net_aangepast(self, member_id, sinds): return self.net_aangepast
    async def open_rankups(self): return self.open
    async def vink_melding_af(self, melding_id, door): self.afgevinkt.append((melding_id, door))
    async def log_rank_wijziging(self, *a): self.historie.append(a)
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


# ---------------------------------------------------------------- ranks uit WOM
TIERS = [RankTier("Guardian", 50, 270, True, False), RankTier("Warden", 60, 365, True, False),
         RankTier("Vanguard", 70, 730, True, False), RankTier("Captain", 170, None, False, True)]


VANDAAG = date(2026, 12, 22)


def _rank_lid(rank, wom_rank=None, vast=False):
    lid = _lid(1, "Speler1", wom_id=1) | {"current_rank": rank, "manual_override": vast}
    lid["member_accounts"][0]["wom_rank"] = wom_rank
    return lid


def _verwerk(lid, rol, open_=(), net_aangepast=False):
    repo = NepRepo([lid], had_historie=True)
    repo.open, repo.net_aangepast = list(open_), net_aangepast

    async def draai():
        leden = await sync_leden(repo, NepWom([WomLid(1, "speler1", "Speler1", rol, None)]), 1,
                                 {t.name for t in TIERS}, naamgeschiedenis=False)
        return leden, await verwerk_wom_ranks(repo, leden, TIERS, VANDAAG)
    return repo, *asyncio.run(draai())


def _open(id_, naar): return {"id": id_, "member_id": "m1", "payload": {"naar": naar}}


def test_rank_in_wom_gegeven_vinkt_de_rankup_af():
    # De bot zette de database al op Warden bij de melding; staff gaf hem daarna in-game.
    repo, leden, res = _verwerk(_rank_lid("Warden", "Guardian"), "warden", [_open(7, "Warden")])
    assert repo.afgevinkt == [(7, "WOM")] and res.afgevinkt == [7] and res.overgenomen == []
    assert repo.lid_updates == {} and repo.acc_updates == {"a1": {"wom_rank": "Warden"}}
    assert is_ledennieuws(leden, res)


def test_rankup_blijft_open_zolang_wom_achterloopt():
    repo, leden, res = _verwerk(_rank_lid("Warden", "Guardian"), "guardian", [_open(7, "Warden")])
    assert repo.afgevinkt == [] and repo.lid_updates == {} and repo.acc_updates == {}
    assert not is_ledennieuws(leden, res)


def test_alleen_de_gegeven_stap_wordt_afgevinkt():
    repo, _, _ = _verwerk(_rank_lid("Vanguard", "Guardian"), "warden", [_open(7, "Warden"), _open(8, "Vanguard")])
    assert repo.afgevinkt == [(7, "WOM")] and repo.lid_updates == {}


def test_nieuwe_rank_uit_wom_wordt_overgenomen():
    repo, _, res = _verwerk(_rank_lid("Guardian", "Guardian"), "captain")
    assert repo.lid_updates["m1"]["current_rank"] == "Captain"
    assert repo.historie == [("m1", "Guardian", "Captain", "wom")]
    assert [(r.van, r.naar) for r in res.overgenomen] == [("Guardian", "Captain")]


def test_verlaging_in_game_wordt_niet_teruggedraaid_door_diensttijd():
    lid = _rank_lid("Warden", "Warden") | {"joined_clan_at": "2025-06-01"}  # recht op Warden
    repo, _, res = _verwerk(lid, "guardian")
    assert repo.lid_updates["m1"]["current_rank"] == "Guardian" and len(res.overgenomen) == 1
    assert repo.claims == [("rank_up:m1:Warden", False)]  # rankcheck meldt deze rank-up niet meer


def test_wanneer_wom_rank_telt():
    def telt(huidig, wom, vorig, vast=False, wachten=False):
        return neem_wom_rank_over(huidig, wom, vorig, vast, wachten, TIERS)
    # Een wijziging in WOM telt meteen, ook als de bot net iets aanpaste.
    assert telt("Guardian", "Captain", "Guardian", wachten=True)
    assert telt("Captain", "Warden", "Captain", wachten=True)
    # WOM niet veranderd: de database volgt, maar pas als in-game de tijd kreeg om bij te trekken.
    assert telt("Captain", "Warden", "Warden")
    assert telt("Guardian", "Warden", "Warden")
    assert not telt("Guardian", "Warden", "Warden", wachten=True)
    # In-game trekt stap voor stap bij: nog geen reden om de rank-up terug te draaien.
    assert not telt("Vanguard", "Warden", "Guardian", wachten=True)
    assert not telt("Guardian", "Captain", "Guardian", vast=True)
    assert not telt("Guardian", "member", "Guardian")
    assert not rankup_gegeven("Warden", "member", TIERS)


def test_oud_verschil_volgt_wom_en_blokkeert_geen_rankup():
    lid = _rank_lid("Captain", "Guardian") | {"joined_clan_at": "2025-06-01"}
    repo, _, res = _verwerk(lid, "guardian")
    assert repo.lid_updates["m1"]["current_rank"] == "Guardian" and len(res.overgenomen) == 1
    assert repo.claims == []  # in-game niet verlaagd: de verdiende rank-up naar Warden wordt gewoon gemeld


def test_rank_net_in_het_dashboard_gezet_blijft_een_dag_staan():
    repo, _, res = _verwerk(_rank_lid("Captain", "Guardian"), "guardian", net_aangepast=True)
    assert repo.lid_updates == {} and res.overgenomen == []


def test_details_noemen_wie_erbij_en_weg_is():
    leden = [_lid(i, f"Speler{i}", wom_id=i) for i in range(1, 9)]
    leden.append(_lid(9, "Oudlid", status="verlaten", wom_id=9))
    wom = [_wom(i, f"Speler{i}") for i in range(1, 8)] + [_wom(9, "Oudlid"), _wom(10, "Nieuw")]
    res = asyncio.run(sync_leden(NepRepo(leden), NepWom(wom), 1, {"Protector"}))
    d = leden_details(res, WomRankResultaat())
    assert d["erbij"] == [{"id": "m9", "rsn": "Oudlid", "terug": True}, {"id": "nieuw1", "rsn": "Nieuw"}]
    assert d["weg"] == [{"id": "m8", "rsn": "Speler8"}]
    assert (d["nieuw"], d["teruggekeerd"], d["vertrokken"]) == (1, 1, 1)


class CogRepo(NepRepo):
    def __init__(self, leden):
        super().__init__(leden, had_historie=True)
        self.runs, self.logs = [], []
    async def rank_tiers(self): return TIERS
    async def start_run(self, kind):
        self.runs.append(kind)
        return len(self.runs)
    async def eind_run(self, run_id, ok, details): self.runs.append((ok, details))
    async def log(self, bericht, *a, **kw): self.logs.append(bericht)


def _cog(repo, rol):
    gevinkt = []

    async def vink(ids): gevinkt.append(ids)
    cog = Progressie.__new__(Progressie)
    cog._sync_slot = asyncio.Lock()
    cog.bot = SimpleNamespace(repo=repo, wom=NepWom([WomLid(1, "speler1", "Speler1", rol, None)]),
                              get_cog=lambda naam: None if naam == "Landing" else SimpleNamespace(vink_rankups=vink))
    return cog, gevinkt


def test_ledencheck_zonder_nieuws_schrijft_niets_op():
    repo = CogRepo([_rank_lid("Warden", "Warden")])
    cog, gevinkt = _cog(repo, "warden")
    asyncio.run(cog.ledencheck(Instellingen()))
    assert repo.runs == [] and repo.logs == [] and gevinkt == [] and cog.bot.wom.gevraagd == []


def test_ledencheck_met_nieuws_legt_vast_en_zet_vinkje():
    repo = CogRepo([_rank_lid("Warden", "Guardian")])
    repo.open = [_open(7, "Warden")]
    cog, gevinkt = _cog(repo, "warden")
    tekst = asyncio.run(cog.ledencheck(Instellingen()))
    assert repo.runs[0] == "leden_check" and repo.runs[1][1]["rankups_afgevinkt"] == 1
    assert gevinkt == [[7]] and "Speler1 (Warden)" in tekst and repo.logs


def test_fout_bij_ranks_bewaart_wel_wie_erbij_is():
    class Kapot(CogRepo):
        async def open_rankups(self): raise RuntimeError("database weg")
    repo = Kapot([])
    cog, _ = _cog(repo, "warden")
    asyncio.run(cog.ledencheck(Instellingen()))
    assert repo.runs[1][1]["erbij"] == [{"id": "nieuw1", "rsn": "Speler1"}]
    assert any("Niet alle ranks" in r for r in repo.logs)


def test_vertrek_wordt_genoteerd_voor_de_status_wijzigt():
    repo = NepRepo([_lid(i, f"Speler{i}", wom_id=i) for i in range(1, 9)])
    gezien = []

    async def noteer(ids): gezien.append((ids, dict(repo.lid_updates)))

    wom = NepWom([_wom(i, f"Speler{i}") for i in range(1, 8)])  # Speler8 weg
    asyncio.run(sync_leden(repo, wom, 1, {"Protector"}, voor_vertrek=noteer))
    assert gezien == [(["m8"], {})] and repo.lid_updates["m8"] == {"status": "verlaten"}


# ---------------------------------------------------------------- iemand anders met een oude naam
class NaamWom(NepWom):
    """`namen`: wat WOM nu bij een speler-ID zegt (None = ID bestaat niet meer, "" = gearchiveerd)."""
    def __init__(self, leden, namen):
        super().__init__(leden)
        self.namen, self.opgezocht = namen, []
    async def naam_van_speler(self, pid):
        self.opgezocht.append(pid)
        if isinstance(self.namen[pid], Exception):
            raise self.namen[pid]
        return self.namen[pid]


def _naam_sync(leden, wom):
    repo = NepRepo(leden, had_historie=True)
    return repo, asyncio.run(sync_leden(repo, wom, 1, {"Protector"}))


def test_nieuweling_met_naam_van_oud_lid_erft_niets():
    oud = _lid(1, "Zezima", status="verlaten", wom_id=1, discord_id="123")
    repo, res = _naam_sync([oud], NaamWom([_wom(2, "Zezima")], {1: "Zez Nieuw"}))
    assert repo.lid_updates == {} and res.teruggekeerd == []
    assert repo.acc_updates == {"a1": {"rsn": "Zez Nieuw", "rsn_normalized": "zez nieuw"}}
    assert res.nieuw_aangemaakt == ["Zezima"] and repo.nieuw[0]["status"] == "koppeling_nodig"


def test_nieuwe_naam_onbekend_dan_komt_de_oude_vrij():
    repo, res = _naam_sync([_lid(1, "Zezima", status="verlaten", wom_id=1)], NaamWom([_wom(2, "Zezima")], {1: ""}))
    assert repo.acc_updates["a1"]["rsn"] == "Zezima (oud 1)" and res.naamwijzigingen == [] and repo.namen == []
    assert res.nieuw_aangemaakt == ["Zezima"]


def test_samengevoegd_profiel_is_nog_steeds_hetzelfde_lid():
    repo, res = _naam_sync([_lid(1, "Zezima", status="verlaten", wom_id=1, discord_id="123")],
                           NaamWom([_wom(2, "Zezima")], {1: None}))
    assert res.teruggekeerd == ["Zezima"] and repo.acc_updates == {"a1": {"wom_player_id": 2}} and repo.nieuw == []


def test_naam_doorgegeven_binnen_de_clan():
    """A heet nu X en B nam A's oude naam: in beide volgordes blijft A zichzelf, zonder extra WOM-verzoek."""
    for wom_leden in ([_wom(1, "Xander"), _wom(2, "Aap")], [_wom(2, "Aap"), _wom(1, "Xander")]):
        wom = NaamWom(wom_leden, {})
        repo, res = _naam_sync([_lid(1, "Aap", wom_id=1)], wom)
        assert repo.acc_updates["a1"]["rsn"] == "Xander" and res.nieuw_aangemaakt == ["Aap"]
        assert res.naamwijzigingen == [("Aap", "Xander")] and res.niet_meer_in_wom == [] and wom.opgezocht == []


def test_kan_wom_het_niet_zeggen_dan_wijzigt_er_niets():
    repo, res = _naam_sync([_lid(1, "Zezima", wom_id=1)], NaamWom([_wom(2, "Zezima")], {1: WomFout("plat")}))
    assert repo.acc_updates == repo.lid_updates == {} and repo.nieuw == [] and res.niet_meer_in_wom == []


# ---------------------------------------------------------------- planner na een mislukte sync
def test_mislukte_sync_laat_de_99_check_voorgaan():
    cog = Progressie.__new__(Progressie)
    cog._sync_mislukt_op = cog._laatste_99_check = None
    cog._laatste_rankcheck = datetime.now(timezone.utc)
    gedaan = []

    async def niets(*_a): pass
    async def instellingen(): return Instellingen(last_wom_sync="2026-01-01T00:00:00+00:00")
    async def volledig(_inst):
        gedaan.append("volledig")
        cog._sync_mislukt_op = datetime.now(timezone.utc)
    async def leden(_inst): gedaan.append("leden")
    async def check(_inst): gedaan.append("99")
    cog._corrigeer_meldingen = cog._herstel_hangende = niets
    cog.volledige_sync, cog.ledencheck, cog.uurlijkse_99_check = volledig, leden, check
    cog.bot = SimpleNamespace(instellingen=instellingen, wom=SimpleNamespace(pauze_resterend=0))
    for _ in range(3):
        asyncio.run(Progressie.planner.coro(cog))
    assert gedaan == ["volledig", "leden", "99"]  # niet elke vijf minuten opnieuw
    cog._sync_mislukt_op -= SYNC_OPNIEUW
    asyncio.run(Progressie.planner.coro(cog))
    assert gedaan[-1] == "volledig"
