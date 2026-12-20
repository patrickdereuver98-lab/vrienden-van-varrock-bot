"""RSN aanvullen in /koppel, /koppellid, /joindatum en /zetrank."""

from src.services.koppel_service import RsnKandidaat, rsn_kandidaten_uit, rsn_suggesties

KANDIDATEN = [
    RsnKandidaat("Zezima"),
    RsnKandidaat("Iron Eieren", gekoppeld=True),
    RsnKandidaat("Eierdop"),
    RsnKandidaat("Oud Lid", verlaten=True),
    RsnKandidaat("Nieuwe Naam", oude_namen=("Ezel Eier",)),
]


def test_eerst_begin_dan_midden_dan_oude_naam():
    uit = rsn_suggesties(KANDIDATEN, "eier")
    assert [w for _, w in uit] == ["Eierdop", "Iron Eieren", "Nieuwe Naam"]
    assert uit[2][0] == "Nieuwe Naam (was Ezel Eier)"


def test_alleen_vrij_laat_gekoppeld_en_verlaten_weg():
    waarden = [w for _, w in rsn_suggesties(KANDIDATEN, "", alleen_vrij=True)]
    assert "Iron Eieren" not in waarden and "Oud Lid" not in waarden
    assert waarden == ["Eierdop", "Nieuwe Naam", "Zezima"]


def test_verlaten_krijgt_label_voor_staff():
    assert rsn_suggesties(KANDIDATEN, "oud") == [("Oud Lid (verlaten)", "Oud Lid")]


def test_spaties_en_underscores_tellen_gelijk_en_max():
    assert [w for _, w in rsn_suggesties(KANDIDATEN, "iron_ei")] == ["Iron Eieren"]
    veel = [RsnKandidaat(f"Lid {i:02d}") for i in range(40)]
    assert len(rsn_suggesties(veel, "lid")) == 25


def test_kandidaten_uit_database_rijen():
    accounts = [
        {"rsn": "Nieuwe Naam", "member_id": "a", "members": {"discord_id": "1", "status": "actief"}},
        {"rsn": "Weg", "member_id": "b", "members": {"discord_id": None, "status": "verlaten"}},
        {"rsn": "", "member_id": "c", "members": {}},
    ]
    historie = [
        {"member_id": "a", "oude_rsn": "Oude Naam"},
        {"member_id": "a", "oude_rsn": "Oude Naam"},
        {"member_id": "a", "oude_rsn": "nieuwe_naam"},
    ]
    uit = rsn_kandidaten_uit(accounts, historie)
    assert uit == [
        RsnKandidaat("Nieuwe Naam", gekoppeld=True, oude_namen=("Oude Naam",)),
        RsnKandidaat("Weg", verlaten=True),
    ]
