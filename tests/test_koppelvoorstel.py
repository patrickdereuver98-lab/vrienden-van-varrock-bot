"""Koppelbericht in Discord: één bericht per nieuw lid, ✅ koppelt, ❌ geeft de volgende suggestie."""

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import src.cogs.koppelvoorstel as mod
from src.cogs.koppelvoorstel import KoppelVoorstel
from src.services import koppel_voorstel_service as kv
from src.services.instellingen import Instellingen
from src.services.koppel_service import koppel_door_staff, koppel_zelf
from src.services.osrs import normaliseer_rsn

NU = datetime(2026, 12, 23, 20, 0, tzinfo=timezone.utc)
A, B = "a" * 36, "b" * 36


def clanlid(mid, rsn, created=NU, **extra):
    return {"id": mid, "discord_id": None, "discord_name": None, "status": "koppeling_nodig",
            "current_rank": "Protector", "joined_clan_at": "2026-12-23", "created_at": created.isoformat(),
            "member_accounts": [{"id": f"acc-{mid}", "rsn": rsn, "is_primary": True}], **extra}


class Repo:
    def __init__(self, *leden):
        self.leden = {lid["id"]: lid for lid in leden}
        self.inst, self.discord, self.voorstel, self.meld, self.voor, self.regels = {}, {}, {}, {}, {}, []

    async def instelling(self, k): return self.inst.get(k)
    async def zet_instelling(self, k, v): self.inst[k] = v
    async def log(self, tekst, *a, **k): self.regels.append(tekst)
    async def alle_leden(self): return [dict(lid) for lid in self.leden.values()]
    async def rsn_kandidaten(self): return [], []
    async def lid_met_accounts(self, i): return self.leden.get(i)
    async def lid_op_discord(self, d): return next((x for x in self.leden.values() if x["discord_id"] == d), None)
    async def werk_lid_bij(self, i, velden): self.leden[i].update(velden)

    async def koppel_lid(self, i, discord_id, naam):
        lid = self.leden[i]
        if lid["discord_id"] or lid["status"] == "verlaten":
            return False
        lid.update(discord_id=discord_id, discord_name=naam, status="actief")
        return True

    async def account_op_rsn(self, norm):
        for lid in self.leden.values():
            for a in lid["member_accounts"]:
                if normaliseer_rsn(a["rsn"]) == norm:
                    return {**a, "member_id": lid["id"], "members": lid}
        return None

    async def discord_leden(self): return list(self.discord.values())
    async def zet_discord_leden(self, rijen): self.discord.update({r["discord_id"]: r for r in rijen})

    async def verwijder_discord_leden(self, ids):
        for i in ids:
            del self.discord[i]

    async def koppel_voorstellen(self, member_id=None):
        rijen = [r for r in self.voorstel.values() if member_id in (None, r["member_id"])]
        return sorted(rijen, key=lambda r: -r["score"])

    async def zet_koppel_voorstellen(self, rijen):
        for r in rijen:
            self.voorstel.setdefault((r["member_id"], r["discord_id"]), {}).update(r)

    async def verwijder_koppel_voorstel(self, m, d): self.voorstel.pop((m, d))

    async def wijs_koppel_voorstel_af(self, m, d, door):
        self.voorstel[(m, d)].update(afgewezen_op=NU.isoformat(), afgewezen_door=door)

    async def vooraf(self): return list(self.voor.values())
    async def verwijder_vooraf(self, d): self.voor.pop(d, None)

    async def zet_vooraf(self, d, rsn, norm, door):
        if any(v["rsn_normalized"] == norm and k != d for k, v in self.voor.items()):
            return False
        self.voor[d] = {"discord_id": d, "rsn": rsn, "rsn_normalized": norm, "door": door,
                        "created_at": NU.isoformat()}
        return True

    async def koppel_meldingen(self): return [dict(m) for m in self.meld.values()]

    async def koppel_melding_op_bericht(self, b):
        return next((dict(m) for m in self.meld.values() if m.get("bericht_id") == b), None)

    async def claim_koppel_melding(self, m):
        if m in self.meld:
            return False
        self.meld[m] = {"member_id": m, "status": "open", "discord_id": None, "created_at": NU.isoformat()}
        return True

    async def verwijder_koppel_melding(self, m): self.meld.pop(m)
    async def werk_koppel_melding_bij(self, m, velden): self.meld[m].update(velden)


class Bericht:
    def __init__(self, tekst):
        self.id, self.channel, self.tekst, self.reacties = 77, SimpleNamespace(id=5), tekst, []

    async def edit(self, content, **_): self.tekst = content
    async def add_reaction(self, r): self.reacties.append(r)
    async def clear_reactions(self): self.reacties = []


def persoon(i, naam, **extra):
    return SimpleNamespace(id=i, name=naam, display_name=naam, global_name=None, bot=False, joined_at=NU, **extra)


def opstelling(monkeypatch, repo, *mensen, staff=True):
    berichten = []
    guild = SimpleNamespace(id=1, chunked=True, members=list(mensen),
                            get_member=lambda i: next((m for m in mensen if m.id == i), None))

    async def stuur(soort, tekst, **_):
        berichten.append(Bericht(tekst))
        return berichten[-1]

    async def kanaal(_i):
        return SimpleNamespace(get_partial_message=lambda _b: berichten[-1])

    async def instellingen():
        return Instellingen(test_mode=False)

    cog = KoppelVoorstel.__new__(KoppelVoorstel)
    cog._slot = asyncio.Lock()
    cog.clanlid_geworden = []

    async def na_koppelen(_i): pass
    async def ruim_vrienden_op(clanleden, _inst): cog.clanlid_geworden = sorted(clanleden)

    async def ruim_vertrokken_op(_inst): pass
    cog.bot = SimpleNamespace(repo=repo, guild=lambda: guild, guild_id=lambda: 1, stuur=stuur, _kanaal=kanaal,
                              get_cog=lambda _n: SimpleNamespace(ruim_vrienden_op=ruim_vrienden_op,
                                                                 ruim_ontkoppeld_op=ruim_vertrokken_op,
                                                                 ruim_vertrokken_op=ruim_vertrokken_op,
                                                                na_koppelen=na_koppelen),
                              instellingen=instellingen, user=None)
    monkeypatch.setattr(mod, "is_staff", lambda *_: staff)
    return cog, berichten


def klik(emoji):
    return SimpleNamespace(emoji=emoji, guild_id=1, message_id=77,
                           member=SimpleNamespace(bot=False, display_name="Patrick"))


async def ronde(cog, nu=NU):
    await cog.verwerk(Instellingen(test_mode=False), nu)


async def test_bestaande_leden_krijgen_geen_bericht(monkeypatch):
    repo = Repo(clanlid(A, "RimRidder69", NU - timedelta(days=2)))
    cog, berichten = opstelling(monkeypatch, repo, persoon(1, "rimridder"))
    await ronde(cog)  # eerste ronde legt alleen het begin vast
    await ronde(cog, NU + timedelta(minutes=5))
    assert berichten == [] and (A, "1") in repo.voorstel  # wel in het dashboard


async def test_nieuw_lid_een_bericht_en_vinkje_koppelt(monkeypatch):
    repo = Repo(clanlid(A, "RimRidder69"))
    repo.inst[kv.VANAF] = (NU - timedelta(hours=1)).isoformat()
    cog, berichten = opstelling(monkeypatch, repo, persoon(1, "rimridder"))
    await ronde(cog)
    await ronde(cog)
    assert len(berichten) == 1 and "rimridder" in berichten[0].tekst and berichten[0].reacties == ["✅", "❌"]
    await cog.on_raw_reaction_add(klik("✅"))
    assert repo.leden[A]["discord_id"] == "1" and repo.leden[A]["status"] == "actief"
    assert berichten[0].tekst == "🔗 **RimRidder69** is gekoppeld aan **rimridder** door Patrick."
    assert repo.meld[A]["status"] == "klaar" and berichten[0].reacties == [] and len(berichten) == 1


async def test_klik_van_een_gewoon_lid_doet_niets(monkeypatch):
    repo = Repo(clanlid(A, "RimRidder69"))
    repo.inst[kv.VANAF] = (NU - timedelta(hours=1)).isoformat()
    cog, _ = opstelling(monkeypatch, repo, persoon(1, "rimridder"), staff=False)
    await ronde(cog)
    await cog.on_raw_reaction_add(klik("✅"))
    assert repo.leden[A]["discord_id"] is None


async def test_kruisje_toont_de_volgende_en_daarna_geen(monkeypatch):
    repo = Repo(clanlid(A, "RimRidder69"))
    repo.inst[kv.VANAF] = (NU - timedelta(hours=1)).isoformat()
    cog, berichten = opstelling(monkeypatch, repo, persoon(1, "rimridder"), persoon(2, "rimridder6"))
    await ronde(cog)
    eerste = repo.meld[A]["discord_id"]
    await cog.on_raw_reaction_add(klik("❌"))
    assert repo.meld[A]["discord_id"] not in (None, eerste) and berichten[0].reacties == ["✅", "❌"]
    await cog.on_raw_reaction_add(klik("❌"))
    assert repo.meld[A]["discord_id"] is None and "Nog geen match" in berichten[0].tekst
    await ronde(cog)
    assert repo.meld[A]["discord_id"] is None and len(berichten) == 1


async def test_elders_gekoppeld_werkt_het_bericht_bij(monkeypatch):
    repo = Repo(clanlid(A, "RimRidder69"))
    repo.inst[kv.VANAF] = (NU - timedelta(hours=1)).isoformat()
    cog, berichten = opstelling(monkeypatch, repo, persoon(1, "bloempot"))
    await ronde(cog)
    repo.leden[A]["discord_id"] = "1"
    await ronde(cog)
    assert "gekoppeld aan **bloempot**" in berichten[0].tekst and repo.meld[A]["status"] == "klaar"


async def test_zelf_kiezen_koppelt_en_rondt_het_bericht_af(monkeypatch):
    repo = Repo(clanlid(A, "RimRidder69"))
    repo.inst[kv.VANAF] = (NU - timedelta(hours=1)).isoformat()
    cog, berichten = opstelling(monkeypatch, repo, persoon(3, "bloempot"))

    async def ja(_g): return True
    cog.mag_kiezen = ja
    await ronde(cog)
    boodschap = await cog.kies(SimpleNamespace(display_name="Patrick"), A, persoon(3, "bloempot"))
    assert "nu gekoppeld aan bloempot" in boodschap and repo.leden[A]["discord_id"] == "3"
    assert "door Patrick" in berichten[0].tekst


async def test_onbekende_rsn_wordt_genoteerd_en_later_gekoppeld(monkeypatch):
    repo = Repo()
    uitkomst = await koppel_door_staff(repo, "1", "Vriend", "Nog Niet Lid", "discord:Patrick")
    assert uitkomst.ok and "koppel vanzelf" in uitkomst.boodschap
    assert not (await koppel_door_staff(repo, "2", "X", "veel te lange naam", "p")).ok
    cog, berichten = opstelling(monkeypatch, repo, persoon(1, "vriend"))
    repo.inst[kv.VANAF] = (NU - timedelta(hours=1)).isoformat()
    await ronde(cog)
    assert repo.voor
    repo.leden[B] = clanlid(B, "Nog_niet lid")
    await ronde(cog)
    assert repo.leden[B]["discord_id"] == "1" and not repo.voor
    assert len(berichten) == 1 and "kreeg deze RSN al van staff" in berichten[0].tekst and berichten[0].reacties == []
    assert cog.clanlid_geworden == ["1"]
    await ronde(cog)
    assert len(berichten) == len(cog.clanlid_geworden) == 1


async def test_nurse_krijgt_geen_suggestie(monkeypatch):
    repo = Repo(clanlid(A, "RimRidder69", current_rank="Nurse"))
    repo.inst[kv.VANAF] = (NU - timedelta(hours=1)).isoformat()
    cog, berichten = opstelling(monkeypatch, repo, persoon(1, "rimridder69"))
    await ronde(cog)
    assert berichten == [] and repo.voorstel == {}


async def test_gelijktijdige_kliks_koppelen_nooit_iemand_die_er_niet_stond(monkeypatch):
    repo = Repo(clanlid(A, "RimRidder69"))
    repo.inst[kv.VANAF] = (NU - timedelta(hours=1)).isoformat()
    cog, _ = opstelling(monkeypatch, repo, persoon(1, "rimridder"), persoon(2, "rimridder6"))
    await ronde(cog)
    async with cog._slot:  # beide kliks lezen het bericht voordat er een verwerkt is
        kliks = [asyncio.create_task(cog.on_raw_reaction_add(klik(e))) for e in ("❌", "✅")]
        for _ in range(5):
            await asyncio.sleep(0)
    await asyncio.gather(*kliks)
    assert repo.leden[A]["discord_id"] is None and repo.meld[A]["discord_id"] == "2"


async def test_vertrokken_of_in_dashboard_afgewezen_koppelt_niet(monkeypatch):
    repo = Repo(clanlid(A, "RimRidder69"))
    repo.inst[kv.VANAF] = (NU - timedelta(hours=1)).isoformat()
    cog, berichten = opstelling(monkeypatch, repo, persoon(1, "rimridder"))
    await ronde(cog)
    repo.leden[A]["status"] = "verlaten"
    await cog.on_raw_reaction_add(klik("✅"))
    assert repo.leden[A]["discord_id"] is None and repo.leden[A]["status"] == "verlaten"
    repo.leden[A]["status"] = "koppeling_nodig"
    await repo.wijs_koppel_voorstel_af(A, "1", "dashboard")
    await cog.on_raw_reaction_add(klik("✅"))
    assert repo.leden[A]["discord_id"] is None and "Nog geen match" in berichten[0].tekst


async def test_blijven_hangen_claim_wordt_opnieuw_geprobeerd(monkeypatch):
    repo = Repo(clanlid(A, "RimRidder69"))
    repo.inst[kv.VANAF] = (NU - timedelta(hours=1)).isoformat()
    cog, berichten = opstelling(monkeypatch, repo, persoon(1, "rimridder"))
    await repo.claim_koppel_melding(A)
    await ronde(cog)
    assert berichten == []
    await ronde(cog, NU + timedelta(minutes=11))
    assert len(berichten) == 1


async def test_vast_ingevulde_rsn_gaat_weg_na_vertrek_uit_discord(monkeypatch):
    repo = Repo()
    await repo.zet_vooraf("9", "Vriend", "vriend", "p")
    cog, _ = opstelling(monkeypatch, repo, persoon(1, "x"))
    await ronde(cog, NU + timedelta(days=29))
    assert repo.voor
    await ronde(cog, NU + timedelta(days=31))
    assert not repo.voor


async def test_zelf_opgeven_koppelt_meteen_of_later():
    repo = Repo(clanlid(A, "RimRidder69"))
    assert (await koppel_zelf(repo, "1", "Rim", "rimridder69")).ok and repo.leden[A]["discord_id"] == "1"
    assert not (await koppel_zelf(repo, "2", "Ander", "RimRidder69")).ok  # al van iemand anders
    assert not (await koppel_zelf(repo, "1", "Rim", "Tweede")).ok and not repo.voor  # zelf al gekoppeld
    later = await koppel_zelf(repo, "2", "Ander", "Nog Niet")
    assert later.ok and later.wacht and repo.voor["2"]["door"] == "zelf"
    assert not (await koppel_zelf(repo, "3", "Derde", "nog_niet")).ok
    # Wat staff invulde gaat voor, en een streepje erachter omzeilt de controle niet
    repo.voor["5"] = {"discord_id": "5", "rsn": "Van Staff", "rsn_normalized": "van staff", "door": "Patrick"}
    staff = await koppel_zelf(repo, "5", "Vijf", "Iets Anders")
    assert staff.wacht and "Van Staff" in staff.boodschap and repo.voor["5"]["rsn"] == "Van Staff"
    assert not (await koppel_zelf(repo, "6", "Zes", "RimRidder69-")).ok


async def test_rsn_van_een_oud_lid_blijft_van_die_persoon():
    repo = Repo(clanlid(A, "Oud Lid", status="verlaten", discord_id="1"))
    assert not (await koppel_zelf(repo, "2", "Ander", "Oud Lid")).ok and not repo.voor
