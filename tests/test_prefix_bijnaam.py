from src.services.instellingen import (
    BIJNAAM_MAX,
    PREFIX_STANDAARD,
    controleer_bijnaam,
    controleer_prefix,
    uit_rijen,
)


def test_prefix_regels():
    assert controleer_prefix("!") is None
    assert controleer_prefix("vvv!") is None
    assert controleer_prefix("") is not None
    assert controleer_prefix("te-lang") is not None
    assert controleer_prefix("a b") is not None
    assert controleer_prefix("/") is not None


def test_bijnaam_regels():
    assert controleer_bijnaam("Varrock Bot 🍺") is None
    assert controleer_bijnaam("x" * (BIJNAAM_MAX + 1)) is not None


def test_instellingen_lezen_prefix_en_bijnaam():
    standaard = uit_rijen({})
    assert standaard.prefix == PREFIX_STANDAARD and standaard.bijnaam is None
    i = uit_rijen({"bot_prefix": "?", "bot_bijnaam": "  VvV Bot "})
    assert i.prefix == "?" and i.bijnaam == "VvV Bot"
    # ongeldige waarden vallen terug op de standaard
    fout = uit_rijen({"bot_prefix": "met spatie", "bot_bijnaam": ""})
    assert fout.prefix == PREFIX_STANDAARD and fout.bijnaam is None
