"""Suggesties: welk Discord-lid hoort bij welke RSN."""

from datetime import date

from src.services.koppel_match import (
    ALLEEN_TIJD,
    STERK,
    ClanLid,
    DiscordLid,
    Voorstel,
    kies_voor_melding,
    maak_voorstellen,
)

DAG = date(2026, 12, 23)


def d(i, naam, weergave=None, sinds=None):
    return DiscordLid(str(i), naam, weergave or naam, sinds)


def paren(voorstellen):
    return [(v.member_id, v.discord_id) for v in voorstellen]


def test_zelfde_naam_met_andere_schrijfwijze_is_sterk():
    [v] = maak_voorstellen([ClanLid("a", "Iron Piet_1")], [d(1, "xx", "iron-piet 1"), d(2, "gerard")])
    assert v.discord_id == "1" and v.score >= STERK and v.reden == "zelfde naam"


def test_rsn_achter_een_streepje_in_de_bijnaam():
    [v] = maak_voorstellen([ClanLid("a", "Zezima")], [d(1, "jan", "Jan | Zezima")])
    assert v.sterk


def test_zonder_cijfers_wordt_sterk_met_dezelfde_dag():
    lid = ClanLid("a", "RimRidder69", DAG)
    [los] = maak_voorstellen([lid], [d(1, "rimridder")])
    [met] = maak_voorstellen([lid], [d(1, "rimridder", sinds=DAG)])
    assert not los.sterk and met.sterk
    assert "zelfde dag" in met.reden


def test_twee_sterke_kandidaten_zijn_geen_van_beide_sterk():
    uit = maak_voorstellen([ClanLid("a", "Zezima")], [d(1, "zezima"), d(2, "x", "Zezima")])
    assert len(uit) == 2 and not any(v.sterk for v in uit)
    uit = maak_voorstellen([ClanLid("a", "Zezima"), ClanLid("b", "Ze zima")], [d(1, "zezima")])
    assert len(uit) == 2 and not any(v.sterk for v in uit)


def test_korte_naam_matcht_niet_toevallig():
    assert maak_voorstellen([ClanLid("a", "Jan")], [d(1, "janneke")]) == []


def test_alleen_tijd_telt_alleen_als_het_een_kant_op_kan():
    lid = ClanLid("a", "Qwerty", DAG)
    [v] = maak_voorstellen([lid], [d(1, "bloempot", sinds=DAG), d(2, "tafel", sinds=date(2025, 1, 1))])
    assert (v.discord_id, v.score) == ("1", ALLEEN_TIJD)
    assert maak_voorstellen([lid], [d(1, "bloempot", sinds=DAG), d(2, "tafel", sinds=DAG)]) == []
    assert maak_voorstellen([lid, ClanLid("b", "Zxcvb", DAG)], [d(1, "bloempot", sinds=DAG)]) == []


def test_oude_rsn_telt_mee_en_afgewezen_komt_niet_terug():
    lid = ClanLid("a", "Nieuwe Naam", oude_namen=("Bananenplant",))
    [v] = maak_voorstellen([lid], [d(1, "bananenplant")])
    assert "oude RSN Bananenplant" in v.reden
    assert maak_voorstellen([lid], [d(1, "bananenplant")], {("a", "1")}) == []


def test_getoonde_suggestie_blijft_staan_tenzij_er_een_sterke_komt():
    zwak, beter, sterk = Voorstel("a", "1", 40, ""), Voorstel("a", "2", 75, ""), Voorstel("a", "3", 95, "")
    assert kies_voor_melding([beter, zwak], "1") == zwak
    assert kies_voor_melding([sterk, zwak], "1") == sterk
    assert kies_voor_melding([beter], "1") == beter
    assert kies_voor_melding([], "1") is None
