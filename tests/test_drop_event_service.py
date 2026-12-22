"""Drop-events: GE-waarden, inleveringen en het verwerken van een screenshot (met nep-repo en nep-Gemini)."""

import asyncio
import contextlib
import json
from datetime import datetime, timezone

from src.services.drop_event_service import DropEventService, inleveringen, items_uit, speler_sleutel
from src.services.ge_prijzen import waarden_uit

UTC = timezone.utc
EVENT = {
    "id": "e1", "title": "Barrows", "starts_at": "2026-12-20T19:30:00+00:00", "ends_at": "2026-12-20T20:30:00+00:00",
    "wachtwoord": "Broederliefde", "item_waarden": {"dharok's helm": 1_000_000},
    "regels": {"items": ["Dharok's helm", "Ahrim's staff"], "pot_gp": 20_000_000, "hoofdprijs_gp": 5_000_000},
}


def test_waarden_uit():
    mapping = [{"id": 4716, "name": "Dharok's helm"}, {"id": 1, "name": "Iets anders"},
               {"id": 2, "name": "Ahrim's staff"}]
    latest = {"4716": {"high": 1_100_000, "low": 900_000}, "2": {"high": None, "low": 80_000}}
    assert waarden_uit(mapping, latest, ["dharok's helm", "Ahrim's staff", "Onbekend"]) == {
        "dharok's helm": 1_000_000, "ahrim's staff": 80_000}


def test_items_en_sleutels():
    assert items_uit([{"naam": "A", "aantal": "2"}, {"naam": ""}, "x"]) == (("A", 2),)
    assert speler_sleutel({"member_id": "m1"}) == "m1"
    assert speler_sleutel({"discord_id": "9"}) == "discord:9"
    rijen = [
        {"status": "goedgekeurd", "member_id": "m1", "rsn": "Pietje", "items": [{"naam": "A", "aantal": 1}],
         "screenshot_tijd": "2026-12-20T19:40:00+00:00"},
        {"status": "twijfel", "member_id": "m1", "items": [{"naam": "A", "aantal": 1}]},
        {"status": "goedgekeurd", "discord_id": "9", "naam": "Henk", "items": [], "created_at": "2026-12-20T19:41:00Z"},
    ]
    inl = inleveringen(rijen, {"m1": "Pietje Main"})
    assert len(inl) == 1 and inl[0].naam == "Pietje Main" and inl[0].sleutel == "m1"


class NepRepo:
    def __init__(self):
        self.rijen: list[dict] = []
        self.hashes: set[str] = set()

    async def lid_op_discord(self, discord_id):
        return {"id": "m1", "member_accounts": [{"rsn": "Pietje"}]} if discord_id == "1" else None

    async def maak_drop_inzending(self, velden):
        if velden["hash"] in self.hashes:
            return None
        self.hashes.add(velden["hash"])
        rij = {**velden, "id": f"i{len(self.rijen)}", "created_at": "2026-12-20T19:50:00+00:00"}
        self.rijen.append(rij)
        return rij

    async def hash_bij_ander_event(self, hash_, event_id):
        return hash_ in getattr(self, "elders", set())

    async def upload_screenshot(self, pad, data, mime):
        return True

    async def werk_drop_inzending_bij(self, inzending_id, velden):
        next(r for r in self.rijen if r["id"] == inzending_id).update(velden)

    async def drop_inzendingen(self, event_id):
        return self.rijen

    async def primaire_rsns(self, ids):
        return {"m1": "Pietje"}


class NepGemini:
    def __init__(self, antwoord):
        self.antwoord = antwoord

    async def lees_afbeelding(self, functie, data, mime, opdracht, max_tokens=400, event_type=None):
        assert "Broederliefde" not in opdracht
        return self.antwoord


GOED = json.dumps({"rsn": "Pietje", "datum": "2026-12-20", "tijd": "19:47", "tijd_bron": "plugin",
                   "wachtwoord": "Broederliefde", "plugin_zichtbaar": True, "bron": "chest",
                   "items": [{"naam": "Dharok's helm", "aantal": 1}], "zekerheid": 0.95, "uitleg": "Kist"})


def verwerk(service, data=b"x", discord_id="1"):
    return asyncio.run(service.verwerk(
        EVENT, data=data, mime="image/png", discord_id=discord_id, naam="Pietje", channel_id="c", message_id="m",
        geplaatst_op=datetime(2026, 12, 20, 19, 50, tzinfo=UTC)))


def test_verwerk_goedgekeurd_en_dubbel():
    repo = NepRepo()
    service = DropEventService(repo, NepGemini(GOED))
    u = verwerk(service)
    assert u.soort == "goedgekeurd"
    assert repo.rijen[0]["items"] == [{"naam": "Dharok's helm", "aantal": 1}]
    assert repo.rijen[0]["bestand"] == "events/e1/i0.png" and repo.rijen[0]["beoordeeld_door"] == "AI"
    assert verwerk(service).soort == "dubbel"
    # andere screenshot van dezelfde drop (zelfde item, zelfde tijd) → twijfel
    assert verwerk(service, data=b"y").soort == "twijfel"
    spelers, _, _ = asyncio.run(service.stand(EVENT))
    assert spelers[0].naam == "Pietje" and spelers[0].items == 1 and spelers[0].waarde == 1_000_000


def test_screenshot_van_een_eerder_event_is_twijfel():
    import hashlib
    repo = NepRepo()
    repo.elders = {hashlib.sha256(b"oud").hexdigest()}
    u = verwerk(DropEventService(repo, NepGemini(GOED)), data=b"oud")
    assert u.soort == "twijfel" and "eerder event" in u.reden


def test_verwerk_zonder_ai_is_twijfel_en_niet_gekoppeld_ook():
    repo = NepRepo()
    assert verwerk(DropEventService(repo, NepGemini(None))).soort == "twijfel"
    assert verwerk(DropEventService(repo, NepGemini(GOED)), data=b"z", discord_id="2").soort == "twijfel"


def test_fout_tijdens_verwerken_laat_niets_op_nieuw_staan():
    class KapotteGemini:
        async def lees_afbeelding(self, *a, **kw):
            raise RuntimeError("kapot")
    repo = NepRepo()
    with contextlib.suppress(RuntimeError):
        verwerk(DropEventService(repo, KapotteGemini()))
    assert repo.rijen[0]["status"] == "twijfel"
