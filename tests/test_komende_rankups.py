"""Komende rank-ups: filter op termijn en rank, en korte tekst voor Discord."""

from datetime import date

from src.services.rank_engine import LidRankInvoer, RankTier, komende_rankups, komende_rankups_tekst

TIERS = [
    RankTier("Recruit", 10, 0, True, False),
    RankTier("Guardian", 20, 30, True, False),
    RankTier("Warden", 30, 365, True, False),
]
VANDAAG = date(2026, 12, 18)


def lid(nr, rank, joined, **kw):
    return (f"speler{nr}", LidRankInvoer(f"id{nr}", rank, joined, **kw))


def test_filter_op_termijn_rank_en_status():
    leden = [
        lid(1, "Guardian", date(2026, 1, 1)),                    # Warden op 1-1-2027: over 14 dagen
        lid(2, "Recruit", date(2026, 12, 10)),                   # Guardian op 9-1-2027: over 22 dagen
        lid(3, "Guardian", date(2026, 6, 1)),                    # Warden pas in juni
        lid(4, "Guardian", date(2026, 1, 1), status="verlaten"),
        lid(5, "Guardian", date(2026, 1, 1), manual_override=True),
        lid(6, "Warden", date(2020, 1, 1)),                      # top van de ladder
    ]
    regels = komende_rankups(leden, TIERS, VANDAAG, binnen_dagen=30)
    assert [r.rsn for r in regels] == ["speler1", "speler2"]
    assert regels[0].dagen_tot == 14 and regels[0].volgende == "Warden"
    assert [r.rsn for r in komende_rankups(leden, TIERS, VANDAAG, rank="guar")] == ["speler1", "speler3"]


def test_achterstand_telt_als_vandaag_en_tekst_is_kort():
    regels = komende_rankups([lid(1, "Recruit", date(2026, 1, 1))], TIERS, VANDAAG)
    assert regels[0].dagen_tot == 0
    tekst = komende_rankups_tekst(regels)
    assert "speler1" in tekst and "vandaag" in tekst
    assert komende_rankups_tekst([]) == "Niemand in deze periode."
    veel = komende_rankups_tekst(regels * 30, max_regels=20)
    assert "nog 10" in veel


def test_niet_gekoppelde_leden_tellen_mee():
    regels = komende_rankups(
        [lid(1, "Guardian", date(2026, 1, 1), status="koppeling_nodig")],
        TIERS, date(2026, 1, 20), binnen_dagen=3650)
    assert [r.rsn for r in regels] == ["speler1"]
