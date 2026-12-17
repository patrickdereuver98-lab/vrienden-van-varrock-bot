"""Tests voor het parsen van vrienden vv.xlsx (met synthetische rijen)."""

from datetime import date

from src.services.excel_import import parse_join_datum, parse_rijen

KOP = ("Discord naam", "Discord ID", "Ingame Naam (RSN)", "Huidige Rank", "Join Datum", "Dagen in Clan",
       "Dagen tot volgende Rank", "Volgende Rank", None, "Info", "EHB", "Runewatch")
RANKS = {"Protector", "Bulwark", "Warden", "Templar", "Nurse"}


def rij(dn, did, rsn, rank, join, koppel="✅ Gekoppeld", info="", ehb="1.0"):
    return (dn, did, rsn, rank, join, 1.0, "-", "-", koppel, info, ehb, "")


def test_datumformaten():
    assert parse_join_datum("2026-11-15") == (date(2026, 11, 15), None)
    assert parse_join_datum("2026-3-12") == (date(2026, 3, 12), None)
    d, w = parse_join_datum("24-11-16")
    assert d == date(2024, 11, 16) and "controleren" in w
    assert parse_join_datum("16-11-2024") == (date(2024, 11, 16), None)
    assert parse_join_datum("Onbekend") == (None, None)
    assert parse_join_datum(None) == (None, None)
    d, w = parse_join_datum("2026-02-31")
    assert d is None and w
    d, w = parse_join_datum("gisteren")
    assert d is None and w


def test_statussen_en_uitzonderingen():
    r = parse_rijen(KOP, [
        rij("Jan", "336043520089653268", "  Jan Speler ", "Protector", "2026-11-15"),
        rij("Onbekend", "Nog geen ID", "geen_id", "Bulwark", "Onbekend", "⚠️ Koppeling nodig"),
        rij("Lid verliet server", "273913250272509953", "Weg", "Warden", "2025-02-28", "❌ Lid verliet server"),
        rij("Piet", "405107723596726273", "Hoog", "Warden", "2026-11-13", info="Te hoge rank"),
        (None,) * 12,
    ], RANKS)
    leden = {lid.rsn: lid for lid in r.leden}
    assert len(leden) == 4 and r.overgeslagen == []
    assert leden["Jan Speler"].rsn_normalized == "jan speler" and leden["Jan Speler"].status == "actief"
    g = leden["geen_id"]
    assert g.status == "koppeling_nodig" and g.discord_id is None and g.discord_naam is None
    assert g.joined_clan_at is None and g.rsn_normalized == "geen id"
    assert leden["Weg"].status == "verlaten" and leden["Weg"].discord_naam is None
    assert leden["Hoog"].skip_auto_rank_until_eligible


def test_dubbele_rsn_en_onbekende_rank_worden_overgeslagen():
    r = parse_rijen(KOP, [
        rij("A", "111111111111111111", "Dubbel", "Protector", "2026-01-01"),
        rij("B", "222222222222222222", "dubbel", "Protector", "2026-01-01"),
        rij("C", "333333333333333333", "Raar", "Keizer", "2026-01-01"),
    ], RANKS)
    assert [lid.rsn for lid in r.leden] == ["Dubbel"]
    assert len(r.overgeslagen) == 2


def test_dubbel_discord_id_wordt_ongekoppeld():
    r = parse_rijen(KOP, [
        rij("A", "111111111111111111", "Een", "Protector", "2026-01-01"),
        rij("A", "111111111111111111", "Twee", "Protector", "2026-01-01"),
    ], RANKS)
    assert r.leden[1].discord_id is None and r.waarschuwingen


def test_samenvatting():
    r = parse_rijen(KOP, [rij("A", "111111111111111111", "Een", "Nurse", "Onbekend")], RANKS)
    s = r.samenvatting()
    assert s["totaal_leden"] == 1 and s["join_datum_onbekend"] == 1 and s["per_rank"] == {"Nurse": 1}
