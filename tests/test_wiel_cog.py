"""Wheel of Pets: winnaars verwerken (wie het eerst inleverde wint, één keer)."""

from types import SimpleNamespace

import discord

from src.cogs.wiel import WheelOfPets
from src.services.instellingen import Instellingen
from src.services.wiel_engine import WielConfig

PETS = [{"naam": n, "categorie": "PvM", "actief": True} for n in ("Vorki", "Olmlet", "Noon")]


class Repo:
    def __init__(self, inzendingen):
        self.inz = {i["id"]: i for i in inzendingen}
        self.rondes = {"r1": {"id": "r1", "categorie": "PvM", "pet": "Vorki", "geeindigd_op": None,
                              "winnaar_inzending": None, "gestart_op": "2026-12-24T09:00:00+00:00"}}

    async def wiel_te_verwerken(self):
        return sorted((dict(i) for i in self.inz.values() if i["status"] == "goedgekeurd" and not i.get("gewonnen_op")),
                      key=lambda i: i["created_at"])

    async def wiel_open_inzendingen(self):
        return [i for i in self.inz.values() if i["status"] in ("nieuw", "twijfel")]

    async def wiel_ronde(self, ronde_id):
        r = self.rondes.get(ronde_id)
        return dict(r) if r else None

    async def wiel_inzending(self, inzending_id):
        return self.inz.get(inzending_id)

    async def werk_wiel_inzending_bij(self, inzending_id, velden):
        self.inz[inzending_id].update(velden)

    async def werk_wiel_ronde_bij(self, ronde_id, velden):
        self.rondes[ronde_id].update(velden)

    async def wiel_pets(self):
        return PETS

    async def zet_wiel_pet_actief(self, naam, actief):
        self.uit_het_rad = [*getattr(self, "uit_het_rad", []), (naam, actief)]

    async def voeg_wiel_pets_toe(self, rijen):
        pass

    async def wiel_vorige_pets(self, categorie, hoeveel):
        return ["Vorki"]

    async def wiel_nieuwe_ronde(self, categorie, pet, aanleiding, door, gemeld=False, intro=None,
                                winnaar=None, prijs=None):
        if winnaar:
            self.rondes["r1"]["winnaar_inzending"] = winnaar
            self.inz[winnaar] |= {"gewonnen_op": "nu", "prijs": prijs}
        for r in self.rondes.values():
            r["geeindigd_op"] = r["geeindigd_op"] or "nu"
        self.rondes["r2"] = {"id": "r2", "categorie": categorie, "pet": pet, "geeindigd_op": None,
                             "winnaar_inzending": None, "intro": intro}

    async def primaire_rsns(self, ids):
        return {}

    bonus = ""

    async def instelling(self, key):
        return self.bonus

    async def zet_instelling(self, key, value):
        self.bonus = value

    async def log(self, *a, **kw):
        pass


def inzending(id_, status, om, wie):
    return {"id": id_, "status": status, "ronde_id": "r1", "created_at": f"2026-12-24T{om}:00+00:00",
            "discord_id": wie, "naam": wie, "rsn": wie}


def cog(repo):
    c = WheelOfPets.__new__(WheelOfPets)
    c.bot = SimpleNamespace(repo=repo, guild=lambda: None)
    c._gevuld = True
    return c


async def test_eerste_wint_en_het_wiel_draait_een_keer():
    repo = Repo([inzending("a", "goedgekeurd", "10:00", "Ann"), inzending("b", "goedgekeurd", "10:05", "Bas")])
    await cog(repo)._verwerk_winnaars(Instellingen(), WielConfig())
    assert repo.inz["a"]["gewonnen_op"] and repo.inz["a"]["prijs"] == "5.000.000 gp"
    assert repo.inz["b"]["status"] == "afgekeurd" and repo.inz["b"]["gemeld"] is False
    assert repo.rondes["r1"]["winnaar_inzending"] == "a"
    assert repo.uit_het_rad == [("Vorki", False)]
    assert repo.rondes["r2"]["pet"] != "Vorki" and "Ann" in repo.rondes["r2"]["intro"]


async def test_latere_wacht_zolang_een_eerdere_bij_staff_ligt():
    repo = Repo([inzending("a", "twijfel", "10:00", "Ann"), inzending("b", "goedgekeurd", "10:05", "Bas")])
    await cog(repo)._verwerk_winnaars(Instellingen(), WielConfig())
    assert not repo.inz["b"].get("gewonnen_op") and "r2" not in repo.rondes


async def test_tweede_screenshot_van_de_winnaar_geeft_geen_kruisje():
    repo = Repo([inzending("a", "goedgekeurd", "10:00", "Ann"), inzending("b", "goedgekeurd", "10:01", "Ann")])
    await cog(repo)._verwerk_winnaars(Instellingen(), WielConfig())
    assert repo.inz["b"]["gemeld"] is True and repo.inz["b"]["reden"] == "Deze pet telde al."


async def test_eerdere_dubbele_pet_zonder_naam_houdt_tegen_een_kale_foto_niet():
    zonder_naam = inzending("a", "twijfel", "10:00", "Ann") | {"ronde_id": None, "ai": {"bewijs": "volger_melding"}}
    repo = Repo([zonder_naam, inzending("b", "goedgekeurd", "10:05", "Bas")])
    await cog(repo)._verwerk_winnaars(Instellingen(), WielConfig())
    assert not repo.inz["b"].get("gewonnen_op")
    repo.inz["a"]["ai"] = {"bewijs": "geen"}
    await cog(repo)._verwerk_winnaars(Instellingen(), WielConfig())
    assert repo.inz["b"]["gewonnen_op"]


async def test_uitbetaalbericht_weg_na_afvinken():
    weg, bevestigd = [], []

    async def delete():
        weg.append(True)

    async def fetch_message(_id):
        return SimpleNamespace(delete=delete)

    async def open_berichten():
        return [{"dedupe_key": "wiel:uitbetaal:abc", "channel_id": "5", "message_id": "9"}]

    async def bevestig(*a):
        bevestigd.append(a)

    bot = SimpleNamespace(get_channel=lambda _: SimpleNamespace(fetch_message=fetch_message),
                          repo=SimpleNamespace(wiel_uitbetaalde_berichten=open_berichten, bevestig_melding=bevestig))
    await WheelOfPets._ruim_uitbetaalberichten(SimpleNamespace(bot=bot))
    assert weg and bevestigd == [("wiel:uitbetaal:abc", 5, None)]


async def test_bericht_dat_nog_draait_krijgt_na_herstart_de_uitslag():
    nieuw = []
    bericht = SimpleNamespace(content="🎡 Het **PvM**-wiel draait…")

    async def edit(content, **_):
        nieuw.append(content)

    bericht.edit = edit

    async def fetch_message(_id):
        return bericht

    async def rondes():
        return [{"id": "r1", "categorie": "PvM", "pet": "Skotos", "intro": None}]

    async def van(_id):
        return {"channel_id": "5", "message_id": "9"}

    bot = SimpleNamespace(get_channel=lambda _: SimpleNamespace(fetch_message=fetch_message),
                          repo=SimpleNamespace(wiel_open_rondes=rondes, wiel_ronde_bericht=van))
    await WheelOfPets._onthul_blijven_hangen(SimpleNamespace(bot=bot))
    assert nieuw == ["🎡 Op het **PvM**-wiel staat nu **Skotos**. Veel succes met hunten!"]


async def test_bonus_geldt_alleen_voor_de_eerstvolgende_winnaar():
    repo = Repo([inzending("a", "goedgekeurd", "10:00", "Ann")])
    repo.bonus = "10.000.000 gp"
    await cog(repo)._verwerk_winnaars(Instellingen(), WielConfig())
    assert repo.inz["a"]["prijs"] == "10.000.000 gp" and repo.bonus == ""


async def test_correctie_past_wielbericht_en_prijszin_aan():
    edits = {}

    def bericht(mid, tekst):
        async def edit(**kw):
            edits[mid] = kw
        return SimpleNamespace(content=tekst, edit=edit)

    alles = {1: bericht(1, "oud"), 2: bericht(2, "Ophalen bij <@&7>.")}
    instelling = [{"sleutel": "wiel:ronde:r1", "ronde": "r2"},
                  {"sleutel": "wiel:uitbetaal:x", "vervang": ["<@&7>", "<@8>"]}]

    async def fetch_message(mid):
        return alles[mid]

    async def lees(_):
        return instelling

    async def zet(_, waarde):
        instelling[:] = waarde

    async def van(sleutel):
        return {"channel_id": "5", "message_id": "1" if "ronde" in sleutel else "2"}

    async def ronde(rid):
        return {"id": rid, "categorie": "PvM", "pet": "Noon" if rid == "r2" else "Vorki",
                "intro": "🎉 gewonnen" if rid == "r1" else None}

    async def gif(*_):
        return b"GIF"

    nep = SimpleNamespace(_wielgif=gif, bot=SimpleNamespace(
        get_channel=lambda _: SimpleNamespace(fetch_message=fetch_message),
        repo=SimpleNamespace(instelling=lees, zet_instelling=zet, wiel_bericht=van, wiel_ronde=ronde)))
    await WheelOfPets._corrigeer_berichten(nep)
    assert edits[1]["content"].startswith("🎉 gewonnen\n") and "**Noon**" in edits[1]["content"]
    assert len(edits[1]["attachments"]) == 1
    assert edits[2]["content"] == "Ophalen bij <@8>." and instelling == []


async def test_overzicht_verhuist_onder_een_nieuw_wielbericht():
    weg, gezet = [], []

    class Kanaal(discord.TextChannel):
        def __init__(self):
            pass

        async def send(self, **_):
            async def pin(**_):
                pass
            return SimpleNamespace(id=30, pin=pin)

        def get_partial_message(self, mid):
            async def delete():
                weg.append(mid)

            async def edit(**_):
                raise AssertionError("het oude overzicht hoort niet bewerkt te worden")
            return SimpleNamespace(delete=delete, edit=edit)

    async def kanaal(_):
        return Kanaal()

    async def rondes():
        return [{}]

    async def lees(_):
        return {"kanaal": "5", "bericht": "10"}

    async def zet(_, waarde):
        gezet.append(waarde)

    async def laatste(_):
        return 20

    async def inhoud():
        return discord.Embed(title="x")

    nep = SimpleNamespace(_bord_sleutel=None, bord_inhoud=inhoud, bot=SimpleNamespace(
        _kanaal=kanaal, repo=SimpleNamespace(wiel_open_rondes=rondes, instelling=lees, zet_instelling=zet,
                                             wiel_laatste_bericht_id=laatste)))
    await WheelOfPets._zet_bord(nep, SimpleNamespace(kanaal_voor=lambda _: 5))
    assert weg == [10] and gezet == [{"kanaal": "5", "bericht": "30"}]


async def test_oude_wielen_weg_en_felicitatie_blijft_zonder_wiel():
    weg, bewerkt = [], []

    class Bericht:
        attachments = ["gif"]

        def __init__(self, mid):
            self.mid = mid

        async def delete(self):
            weg.append(self.mid)

        async def edit(self, **velden):
            bewerkt.append((self.mid, velden["content"], velden["attachments"]))

    async def haal(mid):
        if mid == 3:  # al met de hand verwijderd
            raise discord.NotFound(SimpleNamespace(status=404, reason="weg"), "weg")
        return Bericht(mid)

    async def vorige(*_):
        return [{"id": 3, "intro": None}, {"id": 2, "intro": "Gefeliciteerd!"}, {"id": 1, "intro": None}]

    async def van_ronde(rid):
        return {"channel_id": "5", "message_id": rid}

    nep = SimpleNamespace(bot=SimpleNamespace(repo=SimpleNamespace(
        wiel_vorige_rondes=vorige, wiel_ronde_bericht=van_ronde)))
    await WheelOfPets._ruim_oude_wielen(nep, {"id": 4, "categorie": "PvM"},
                                        SimpleNamespace(id=5, fetch_message=haal))
    assert weg == [1] and bewerkt == [(2, "Gefeliciteerd!", [])]
