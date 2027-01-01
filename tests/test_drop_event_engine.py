"""Drop-events (Barrows): controles, telling, potverdeling en hoofdprijs."""

import json
from dataclasses import replace
from datetime import datetime, timedelta, timezone

from src.services.drop_event_engine import (
    AFGEKEURD,
    FOUT,
    GOED,
    GOEDGEKEURD,
    TWIJFEL,
    Context,
    DropLezing,
    DropRegels,
    EerderItem,
    Inlevering,
    afstand,
    bereken_uitslag,
    beslis,
    controleer_wachtwoord,
    drop_prompt,
    gp_tekst,
    inleveren_open,
    lees_datum,
    lees_drop_antwoord,
    lees_tijd,
    na_vinkje,
    prijzen_regels,
    regels_uit_json,
    stand,
    stand_regels,
    stand_sleutel,
    uitslag_json,
    verdeel_pot,
)
from src.services.icoon_herkenning import IcoonLezing, IcoonVondst

UTC = timezone.utc
# 20:30-21:30 Nederlandse tijd (winter, UTC+1) = 19:30-20:30 UTC
START = datetime(2026, 12, 20, 19, 30, tzinfo=UTC)
EIND = datetime(2026, 12, 20, 20, 30, tzinfo=UTC)
ITEMS = ("Dharok's helm", "Dharok's platebody", "Karil's crossbow", "Ahrim's staff")
REGELS = DropRegels(items=ITEMS, pot_gp=20_000_000, hoofdprijs_gp=5_000_000)


def ctx(**kw) -> Context:
    basis = dict(start=START, eind=EIND, geplaatst_op=datetime(2026, 12, 20, 20, 0, tzinfo=UTC),
                 wachtwoord="Broederliefde", lid_rsns=frozenset({"pietje"}))
    basis.update(kw)
    return Context(**basis)


def lezing(**kw) -> DropLezing:
    basis = dict(rsn="Pietje", datum="2026-12-20", tijd="19:47", tijd_bron="plugin", wachtwoord="Broederliefde",
                 plugin_zichtbaar=True, bron="chest", items=(("Dharok's helm", 1),), zekerheid=0.95,
                 uitleg="Kist met Dharok's helm")
    basis.update(kw)
    return DropLezing(**basis)


# ------------------------------------------------------------------ Gemini-antwoord

def test_lees_antwoord_volledig():
    tekst = ('{"rsn": "Pietje", "datum": "2026-12-20", "tijd": "19:47:12", "tijd_bron": "plugin", '
             '"wachtwoord": "Broederliefde", "plugin_zichtbaar": true, "bron": "beide", '
             '"items": [{"naam": "Dharok\'s helm", "aantal": 1}, {"naam": "Bolt rack", "aantal": 120}], '
             '"geen_drop": false, "lijkt_bewerkt": false, "zekerheid": 0.9, "uitleg": "Kist"}')
    lz = lees_drop_antwoord(tekst)
    assert lz is not None
    assert lz.rsn == "Pietje" and lz.tijd == "19:47:12" and lz.plugin_zichtbaar
    assert lz.items == (("Dharok's helm", 1), ("Bolt rack", 100))  # aantal begrensd


def test_lees_antwoord_ongeldig():
    assert lees_drop_antwoord(None) is None
    assert lees_drop_antwoord("geen json") is None
    lz = lees_drop_antwoord('{"zekerheid": "veel", "tijd_bron": "raar", "items": "x"}')
    assert lz is not None and lz.zekerheid == 0 and lz.tijd_bron == "onbekend" and lz.items == ()


def test_prompt_noemt_items_maar_niet_het_wachtwoord():
    p = drop_prompt(ITEMS)
    assert "Dharok's helm" in p and "Broederliefde" not in p


# ------------------------------------------------------------------ losse controles

def test_datum_en_tijd_lezen():
    assert lees_datum("2026-12-20").day == 20
    assert lees_datum("20-12-2026").month == 12
    assert lees_datum("20/12/26").year == 2026
    assert lees_datum("32-13-2026") is None
    assert lees_datum("") is None
    assert lees_tijd("19:47").minute == 47
    assert lees_tijd("19.47.12").second == 12
    assert lees_tijd("25:00") is None


def test_wachtwoord():
    assert afstand("broederliefde", "broederlefde") == 1
    assert controleer_wachtwoord("broeder liefde", "Broederliefde", 0.9, 0.8).uitkomst == GOED
    assert controleer_wachtwoord("Broederlefde", "Broederliefde", 0.9, 0.8).uitkomst == GOED  # 1 letter
    assert controleer_wachtwoord("Barroumance", "Barrowmance", 0.95, 0.8).uitkomst == GOED  # u/w
    assert controleer_wachtwoord("Broedrlefde", "Broederliefde", 0.9, 0.8).uitkomst == TWIJFEL
    assert controleer_wachtwoord("", "Broederliefde", 0.9, 0.8).uitkomst == TWIJFEL
    # geen overlay en geen wachtwoord, zeker gelezen = afgekeurd
    assert controleer_wachtwoord("", "Broederliefde", 0.95, 0.8, overlay_zichtbaar=False).uitkomst == FOUT
    assert controleer_wachtwoord("", "Broederliefde", 0.5, 0.8, overlay_zichtbaar=False).uitkomst == TWIJFEL
    assert controleer_wachtwoord("Zusterliefde", "Broederliefde", 0.9, 0.8).uitkomst == FOUT
    assert controleer_wachtwoord("Zusterliefde", "Broederliefde", 0.5, 0.8).uitkomst == TWIJFEL


def test_regels_uit_json_robuust():
    r = regels_uit_json({"items": ["A", "a", "", None, "B"], "pot_gp": "20000000", "drempel": 5,
                         "screenshot_tijdzone": "Mars/Olympus", "automatisch": False})
    assert r.items == ("A", "B") and r.pot_gp == 20_000_000 and r.drempel == 1.0
    assert r.screenshot_tijdzone == "UTC" and r.automatisch is False
    assert regels_uit_json(None) == DropRegels()


def test_inleveren_open_met_marge():
    assert not inleveren_open(START - timedelta(seconds=1), START, EIND, REGELS)
    assert inleveren_open(EIND + timedelta(minutes=14), START, EIND, REGELS)
    assert not inleveren_open(EIND + timedelta(minutes=15), START, EIND, REGELS)


# ------------------------------------------------------------------ beslissen

def test_alles_klopt_is_goedgekeurd():
    b = beslis(lezing(), REGELS, ctx())
    assert b.status == GOEDGEKEURD
    assert b.items == (("Dharok's helm", 1),)
    assert b.screenshot_tijd == datetime(2026, 12, 20, 19, 47, tzinfo=UTC)


def test_geen_lezing_is_twijfel():
    assert beslis(None, REGELS, ctx()).status == TWIJFEL


def test_plugin_tijd_is_utc():
    # 21:47 op de screenshot is als UTC 22:47 Nederlandse tijd: buiten het event.
    b = beslis(lezing(tijd="21:47"), REGELS, ctx())
    assert b.status == AFGEKEURD and "Buiten de eventtijd" in b.reden


def test_tijd_alleen_goed_in_andere_tijdzone_is_twijfel():
    # 20:47 als UTC = 21:47 NL (na het einde); als NL-tijd zou het wel passen.
    b = beslis(lezing(tijd="20:47"), REGELS, ctx(geplaatst_op=EIND + timedelta(minutes=20)))
    assert b.status == TWIJFEL and "tijdzone" in b.reden


def test_ingame_chat_is_nederlandse_tijd_maar_zonder_plugin_geen_twijfel_om_plugin():
    b = beslis(lezing(tijd="20:47", tijd_bron="ingame_chat", plugin_zichtbaar=False), REGELS, ctx())
    assert b.status == GOEDGEKEURD


def test_geen_datum_is_twijfel():
    b = beslis(lezing(datum=""), REGELS, ctx())
    assert b.status == TWIJFEL and "geen datum" in b.reden


def test_tijd_na_posten_is_twijfel():
    b = beslis(lezing(tijd="19:59"), REGELS, ctx(geplaatst_op=datetime(2026, 12, 20, 19, 40, tzinfo=UTC)))
    assert b.status == TWIJFEL


def test_testevent_slaat_tijd_over():
    r = DropRegels(items=ITEMS, tijd_controleren=False)
    b = beslis(lezing(datum="2025-01-01", tijd="10:00"), r, ctx())
    assert b.status == GOEDGEKEURD


def test_verkeerd_wachtwoord_is_afgekeurd():
    b = beslis(lezing(wachtwoord="Kippensoep"), REGELS, ctx())
    assert b.status == AFGEKEURD and "wachtwoord" in b.reden


def test_rsn_van_een_ander_of_niet_gekoppeld_is_twijfel():
    assert beslis(lezing(rsn="Henkie"), REGELS, ctx()).status == TWIJFEL
    assert beslis(lezing(), REGELS, ctx(lid_rsns=frozenset())).status == TWIJFEL
    assert beslis(lezing(rsn="pietje "), REGELS, ctx()).status == GOEDGEKEURD


def test_item_niet_van_de_lijst():
    assert beslis(lezing(items=(("Bolt rack", 50),)), REGELS, ctx()).status == TWIJFEL
    b = beslis(lezing(items=(), geen_drop=True, kist_waarde=25_000), REGELS, ctx())
    assert b.status == AFGEKEURD


def test_meerdere_items_in_een_kist():
    b = beslis(lezing(items=(("Dharok's helm", 1), ("karils crossbow", 1))), REGELS, ctx())
    assert b.status == GOEDGEKEURD and b.aantal == 2


def test_lage_zekerheid_bewerkt_en_geen_plugin_zijn_twijfel():
    assert beslis(lezing(zekerheid=0.5), REGELS, ctx()).status == TWIJFEL
    assert beslis(lezing(lijkt_bewerkt=True), REGELS, ctx()).status == TWIJFEL
    assert beslis(lezing(plugin_zichtbaar=False), REGELS, ctx()).status == TWIJFEL


def test_zelfde_item_rond_dezelfde_tijd_is_twijfel():
    eerder = (EerderItem("Dharok's helm", datetime(2026, 12, 20, 19, 46, tzinfo=UTC)),)
    assert beslis(lezing(), REGELS, ctx(eerder=eerder)).status == TWIJFEL
    later = (EerderItem("Dharok's helm", datetime(2026, 12, 20, 19, 40, tzinfo=UTC)),)
    assert beslis(lezing(), REGELS, ctx(eerder=later)).status == GOEDGEKEURD


def test_automatisch_uit_laat_staff_goedkeuren():
    r = DropRegels(items=ITEMS, automatisch=False)
    assert beslis(lezing(), r, ctx()).status == TWIJFEL


# ------------------------------------------------------------------ telling en prijzen

def inl(sleutel: str, naam: str, *items: str, minuut: int = 0) -> Inlevering:
    return Inlevering(sleutel, naam, tuple((i, 1) for i in items), START + timedelta(minutes=minuut))


def test_voorbeeld_van_patrick():
    """Pietje 2, Henkie 3, Rickert 1 → 6,66m / 10m / 3,33m (naar beneden op 10k)."""
    waarden = {"dharok's helm": 1_000_000}
    s = stand([inl("p", "Pietje", "Dharok's helm", "Dharok's helm"),
               inl("h", "Henkie", "Dharok's helm", "Dharok's helm", "Dharok's helm"),
               inl("r", "Rickert", "Dharok's helm")], waarden)
    u = bereken_uitslag(s, REGELS)
    assert [r.naam for r in s] == ["Henkie", "Pietje", "Rickert"]
    assert u.pot_delen == {"h": 10_000_000, "p": 6_660_000, "r": 3_330_000}
    assert u.rest_gp == 10_000
    assert u.hoofdprijs is not None and u.hoofdprijs.naam == "Henkie"
    assert u.prijs_van("h", REGELS.hoofdprijs_gp) == 15_000_000
    tekst = prijzen_regels(u, REGELS)
    assert "**Henkie**: 10m (3/6) + 5m hoofdprijs" in tekst and "**Rickert**: 3,33m (1/6)" in tekst


def test_alts_tellen_samen_per_sleutel():
    s = stand([inl("lid1", "Pietje", "Ahrim's staff"), inl("lid1", "Pietje", "Karil's crossbow", minuut=5)], {})
    assert len(s) == 1 and s[0].items == 2 and s[0].zonder_prijs == 2


def test_gelijkspel_laagste_waarde_wint():
    waarden = {"dharok's platebody": 2_000_000, "ahrim's staff": 100_000}
    s = stand([inl("a", "Duur", "Dharok's platebody"), inl("b", "Goedkoop", "Ahrim's staff")], waarden)
    u = bereken_uitslag(s, REGELS)
    assert u.hoofdprijs.naam == "Goedkoop" and "laagste waarde" in u.hoofdprijs_uitleg


def test_gelijkspel_zelfde_waarde_eerste_laatste_item_wint():
    s = stand([inl("a", "Later", "Ahrim's staff", minuut=30), inl("b", "Eerder", "Ahrim's staff", minuut=10)],
              {"ahrim's staff": 100_000})
    u = bereken_uitslag(s, REGELS)
    assert u.hoofdprijs.naam == "Eerder" and "het eerst" in u.hoofdprijs_uitleg


def test_geen_drops():
    u = bereken_uitslag([], REGELS)
    assert u.hoofdprijs is None and u.rest_gp == REGELS.pot_gp
    assert "pot blijft staan" in prijzen_regels(u, REGELS)
    assert "Nog geen" in stand_regels([])


def test_verdeel_pot_nooit_meer_dan_pot():
    s = stand([inl(str(i), f"S{i}", "Ahrim's staff") for i in range(7)], {})
    delen = verdeel_pot(s, 20_000_000, 10_000)
    assert sum(delen.values()) <= 20_000_000 and all(d == 2_850_000 for d in delen.values())


def test_stand_tekst_en_sleutel():
    s = stand([inl("h", "Henkie", "Dharok's helm")], {"dharok's helm": 1_250_000})
    assert stand_regels(s) == "🥇 **Henkie** · 1 item · 1,25m"
    a = stand_sleutel([inl("h", "Henkie", "Dharok's helm")])
    assert a == stand_sleutel([inl("h", "Henkie", "Dharok's helm", minuut=3)])
    assert a != stand_sleutel([inl("h", "Henkie", "Dharok's helm", "Ahrim's staff")])


def test_uitslag_json():
    s = stand([inl("h", "Henkie", "Dharok's helm")], {"dharok's helm": 1_000_000})
    j = uitslag_json(bereken_uitslag(s, REGELS), REGELS, {"dharok's helm": 1_000_000})
    assert j["regels"][0]["prijs"] == 25_000_000 and j["hoofdprijs"] == "h"


def test_gp_tekst():
    assert gp_tekst(20_000_000) == "20m"
    assert gp_tekst(3_330_000) == "3,33m"
    assert gp_tekst(450_000) == "450k"
    assert gp_tekst(1_500) == "1,5k"
    assert gp_tekst(800) == "800 gp"


def test_tekst_waarden_in_nederlandse_tijd():
    from src.services.drop_event_engine import tekst_waarden
    w = tekst_waarden("Barrows", START, EIND, REGELS, "Broederliefde", "123")
    assert w["start"] == "20:30" and w["einde"] == "21:30" and w["inleveren_tot"] == "21:45"
    assert w["datum"] == "zondag 20 december" and w["pot"] == "20m" and w["hoofdprijs"] == "5m"
    assert w["kanaal"] == "<#123>"


def test_tekst_waarden_event_over_meerdere_dagen():
    from src.services.drop_event_engine import tekst_waarden
    w = tekst_waarden("Test", START, START + timedelta(hours=24), REGELS, "x", None)
    assert w["start"] == "20:30" and w["einde"] == "maandag 21 december 20:30"
    assert w["kanaal"] == "dit kanaal"


def test_herinnering_einde_en_agenda():
    from src.services.drop_event_engine import agenda_omschrijving, einde_tekst, herinnering_tekst, tekst_waarden
    w = tekst_waarden("Barrows-event", START, EIND, REGELS, "Broederliefde", "123")
    h = herinnering_tekst(w, 60)
    assert "over een uur" in h and "20:30 tot 21:30" in h and "Broederliefde" not in h
    assert "tot **21:45**" in einde_tekst(w, 15)
    assert "nagekeken" in einde_tekst(w, 0)
    a = agenda_omschrijving(w, REGELS)
    assert "20m" in a and "5m" in a and "Broederliefde" not in a


def test_alleen_datum_buiten_event_is_fout():
    """Patricks test: 'Nov. 24' bij de chattabs, geen overlay, geen wachtwoord → ❌."""
    ctx = Context(wachtwoord="Barrowmance", start=datetime(2026, 12, 19, 19, 30, tzinfo=UTC),
                  eind=datetime(2026, 12, 19, 20, 30, tzinfo=UTC), event_tijdzone="Europe/Amsterdam",
                  geplaatst_op=datetime(2026, 12, 19, 19, 34, tzinfo=UTC), lid_rsns=frozenset({"niet eieren"}))
    lezing = DropLezing(rsn="niet eieren", datum="2026-11-24", tijd="", tijd_bron="onbekend",
                        wachtwoord="", plugin_zichtbaar=False, bron="chest",
                        items=(("Dharok's platelegs", 1),), geen_drop=False, zekerheid=0.95)
    besluit = beslis(lezing, DropRegels(items=("Dharok's platelegs",)), ctx)
    assert besluit.status == "afgekeurd"
    assert "buiten het event" in besluit.reden and "wachtwoord" in besluit.reden


def test_rsn_check_uit():
    ctx = Context(wachtwoord="Barrowmance", start=datetime(2026, 12, 19, 19, 30, tzinfo=UTC),
                  eind=datetime(2026, 12, 19, 20, 30, tzinfo=UTC),
                  geplaatst_op=datetime(2026, 12, 19, 19, 42, tzinfo=UTC), lid_rsns=frozenset({"eieren"}))
    lezing = DropLezing(rsn="Sheep23", datum="2026-12-19", tijd="19:40", tijd_bron="plugin",
                        wachtwoord="Barrowmance", plugin_zichtbaar=True, bron="clanchat",
                        items=(("Dharok's greataxe", 1),), ontvangers=(("Dharok's greataxe", "Sheep23"),),
                        zekerheid=0.95)
    aan = DropRegels(items=("Dharok's greataxe",))
    assert beslis(lezing, aan, ctx).status == TWIJFEL
    uit = regels_uit_json({"items": ["Dharok's greataxe"], "rsn_controleren": False})
    assert beslis(lezing, uit, ctx).status == GOEDGEKEURD


def test_kist_zonder_herkend_item_gaat_naar_staff():
    """Verac's brassard werd gemist (19-12): kist van 208k zonder herkend item = 🔎, niet ❌."""
    ctx = Context(wachtwoord="Barrowmance", start=datetime(2026, 12, 19, 19, 30, tzinfo=UTC),
                  eind=datetime(2026, 12, 19, 20, 30, tzinfo=UTC),
                  geplaatst_op=datetime(2026, 12, 19, 19, 45, tzinfo=UTC))
    basis = dict(rsn="Nutzzzr", datum="2026-12-19", tijd="19:41", tijd_bron="plugin", wachtwoord="Barrowmance",
                 plugin_zichtbaar=True, bron="chest", geen_drop=True, zekerheid=0.95)
    r = regels_uit_json({"items": ["Verac's brassard"], "rsn_controleren": False})
    assert beslis(DropLezing(**basis, kist_waarde=208_738), r, ctx).status == TWIJFEL
    assert beslis(DropLezing(**basis, kist_waarde=0), r, ctx).status == TWIJFEL
    assert beslis(DropLezing(**basis, kist_waarde=21_000), r, ctx).status == AFGEKEURD
    assert beslis(DropLezing(**{**basis, "bron": "anders"}), r, ctx).status == AFGEKEURD
    # kist dicht, maar de chatregel zegt 348k (PvM Woozy, 19-12)
    assert beslis(DropLezing(**{**basis, "bron": "anders"}, kist_waarde=348_662), r, ctx).status == TWIJFEL


# ------------------------------------------------------------------ icoon-check

def kist(*vondsten: tuple[str, float], gevonden: bool = True) -> IcoonLezing:
    return IcoonLezing(gevonden, 1.0 if gevonden else 0.3, 1.0,
                       tuple(IcoonVondst(n, s, 0.5, 400 + 40 * i, 270) for i, (n, s) in enumerate(vondsten)))


AAN = replace(REGELS, icoon_modus="aan")


def test_icoon_modus_uit_json():
    assert regels_uit_json({}).icoon_modus == "schaduw"
    assert regels_uit_json({"icoon_modus": "aan"}).icoon_modus == "aan"
    assert regels_uit_json({"icoon_modus": "raar"}).icoon_modus == "schaduw"


def test_icoon_vindt_wat_de_ai_miste():
    """Verac's flail (19-12): Gemini zag niets, het icoon wel."""
    geen = lezing(items=(), geen_drop=True)
    b = beslis(geen, AAN, ctx(), kist(("Karil's crossbow", 0.99)))
    assert b.status == GOEDGEKEURD and b.items == (("Karil's crossbow", 1),)
    assert "icoon" in b.reden
    # alleen een hint (rare schaal): staff kijkt, niet afkeuren
    b = beslis(geen, AAN, ctx(), kist(("Karil's crossbow", 0.75)))
    assert b.status == TWIJFEL and b.items == () and "lijkt Karil's crossbow" in b.reden


def test_icoon_spreekt_ai_tegen_is_twijfel():
    """Gemini zag Ahrim's staff, in de kist lag Dharok's helm (Woozy, 19-12)."""
    b = beslis(lezing(items=(("Ahrim's staff", 1),)), AAN, ctx(), kist(("Dharok's helm", 0.997)))
    assert b.status == TWIJFEL and "maar in de kist ligt Dharok's helm" in b.reden


def test_icoon_bevestigt_of_vult_aan():
    b = beslis(lezing(), AAN, ctx(), kist(("Dharok's helm", 0.99)))
    assert b.status == GOEDGEKEURD and any(c.tekst.startswith("Iconen bevestigen") for c in b.controles)
    b = beslis(lezing(), AAN, ctx(), kist(("Dharok's helm", 0.99), ("Ahrim's staff", 0.95)))
    assert b.status == GOEDGEKEURD and dict(b.items) == {"Dharok's helm": 1, "Ahrim's staff": 1}


def test_geen_kist_of_niets_herkend_laat_de_ai_beslissen():
    assert beslis(lezing(), AAN, ctx(), kist(gevonden=False)).status == GOEDGEKEURD
    assert beslis(lezing(), AAN, ctx(), kist()).status == GOEDGEKEURD   # bv. drop uit de clanchat
    assert beslis(lezing(items=(), geen_drop=True, bron="anders"), AAN, ctx(), kist()).status == AFGEKEURD


def test_schaduwmodus_verandert_niets():
    geen = lezing(items=(), geen_drop=True)
    zonder = beslis(geen, REGELS, ctx())
    met = beslis(geen, REGELS, ctx(), kist(("Karil's crossbow", 0.99)))
    assert (met.status, met.items, met.reden) == (zonder.status, zonder.items, zonder.reden)
    proef = [c for c in met.controles if c.naam == "iconen"]
    assert proef and proef[0].uitkomst == GOED and "Karil's crossbow (99%)" in proef[0].tekst
    uit = replace(REGELS, icoon_modus="uit")
    assert not [c for c in beslis(geen, uit, ctx(), kist(("Karil's crossbow", 0.99))).controles if c.naam == "iconen"]


def test_icoon_mist_een_van_twee_items_is_geen_tegenspraak():
    twee = lezing(items=(("Dharok's helm", 1), ("Ahrim's staff", 1)))
    b = beslis(twee, AAN, ctx(), kist(("Dharok's helm", 0.99)))
    assert b.status == GOEDGEKEURD and dict(b.items) == {"Dharok's helm": 1, "Ahrim's staff": 1}


# ------------------------------------------------------------------ clanchat: van wie is de drop?
def test_drop_van_een_ander_in_de_clanchat_is_twijfel():
    def kijk(*ontvangers, regels=REGELS, bron="clanchat"):
        return beslis(lezing(bron=bron, ontvangers=ontvangers), regels, ctx())
    b = kijk(("Dharok's helm", "Koen"))
    assert b.status == TWIJFEL and "Dharok's helm van Koen" in b.reden
    assert kijk(("Dharok's helm", "Pietje")).status == GOEDGEKEURD
    assert kijk().status == TWIJFEL  # uit de chat, maar van wie is niet te lezen
    assert kijk(bron="chest").status == GOEDGEKEURD
    # Een drop van een ander die niet meetelt (geen event-item) doet er niet toe.
    assert kijk(("Dharok's helm", "Pietje"), ("Dragon bones", "Koen")).status == GOEDGEKEURD


def test_ontvanger_uit_het_antwoord():
    tekst = json.dumps({"rsn": "Pietje", "bron": "clanchat", "items": [
        {"naam": "Dharok's helm", "aantal": 1, "ontvanger": "Koen"}, {"naam": "Ahrim's staff", "ontvanger": ""}]})
    assert lees_drop_antwoord(tekst).ontvangers == (("Dharok's helm", "Koen"),)


def _rij(nr, status, *items):
    return {"id": nr, "status": status, "items": [{"naam": i, "aantal": 1} for i in items]}


def test_vinkje_geldt_alleen_voor_wat_open_staat():
    open_, fout = _rij(1, TWIJFEL, "Dharok's helm"), _rij(2, "afgekeurd", "Ahrim's staff")
    assert na_vinkje([open_, fout]) == ([open_], [], False)
    assert na_vinkje([fout]) == ([fout], [], False)  # staff draait een afkeuring terug
    assert na_vinkje([_rij(3, GOEDGEKEURD, "Dharok's helm"), fout]) == ([], [], False)
    assert na_vinkje([_rij(4, TWIJFEL)]) == ([], [], True)


def test_vinkje_telt_dezelfde_drop_een_keer():
    kist, chat, goed = (_rij(1, TWIJFEL, "Dharok's helm"), _rij(2, TWIJFEL, "Dharok's Helm"),
                        _rij(3, GOEDGEKEURD, "Dharok's helm"))
    assert na_vinkje([kist, chat]) == ([kist], [chat], False)
    assert na_vinkje([goed, chat]) == ([], [chat], False)
    ander = _rij(4, TWIJFEL, "Ahrim's staff")
    assert na_vinkje([kist, ander]) == ([kist, ander], [], False)
    beide = _rij(5, TWIJFEL, "Dharok's helm", "Ahrim's staff")
    assert na_vinkje([kist, beide]) == ([beide], [kist], False)  # de volledigste telt
    assert na_vinkje([goed, beide]) == ([], [], True)  # deels al geteld: staff kiest in het dashboard
