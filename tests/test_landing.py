"""Landingsbericht: pas na regels én een geldige RSN krijgt iemand zijn rol."""

from types import SimpleNamespace

import discord
import pytest

from src.cogs.landing import Landing
from src.services.instellingen import Instellingen, uit_rijen
from src.services.koppel_service import Uitkomst
from src.services.landing import RolInfo, controle_tekst, rol_probleem
from src.services.rank_engine import RankTier


def test_rol_probleem():
    goed = RolInfo("Akkoord regels", True, [])
    assert rol_probleem(goed, "x") is None
    assert "niet gekozen" in rol_probleem(None, "x")
    assert "staffrechten" in rol_probleem(RolInfo("Captain", True, ["manage_messages"]), "x")
    assert "boven mijn eigen rol" in rol_probleem(RolInfo("Vrienden", False, []), "x")
    assert "bot" in rol_probleem(RolInfo("Booster", True, [], van_bot=True), "x")


def test_controle_en_instellingen():
    tekst = controle_tekst(["Fout."], ["chat"], 2, 5)
    assert "⚠️ Fout." in tekst and "#chat" in tekst and "2 kanalen" in tekst and "5 mensen" in tekst
    assert "geen kanalen" in controle_tekst([], [], 0, 0)
    inst = uit_rijen({"landing_rol_akkoord": "11", "landing_rol_vrienden": "", "landing_ticket_kanaal": "33"})
    assert (inst.rol_akkoord, inst.rol_vrienden, inst.ticket_kanaal) == (11, None, 33)


class Rol:
    managed = False

    def __init__(self, i, naam, positie, **rechten):
        self.id, self.name, self.positie, self.permissions = i, naam, positie, discord.Permissions(**rechten)

    def is_default(self): return False
    def __lt__(self, ander): return self.positie < ander.positie
    def __ge__(self, ander): return self.positie >= ander.positie


class Lid(discord.Member):
    __slots__ = ()


PROT, TEMPLAR = Rol(5, "Protector", 1.5), Rol(6, "Templar", 1.8)
TIERS = [RankTier("Protector", 10, 0, True, False, "5"), RankTier("Templar", 80, 1095, True, True, "6"),
         RankTier("Captain", 170, None, False, True, "3")]
AKKOORD, VRIEND, STAF = Rol(1, "Akkoord regels", 1), Rol(2, "Vrienden", 2), Rol(3, "Captain", 3)
HOOG = Rol(4, "Jarig", 4)  # zonder rechten, maar boven Captain telt een rol als staff


@pytest.fixture
def opstelling():
    def maak(uitkomst=None, bestaand=None, akkoord=1, test_mode=False, stuk=False, rollen=()):
        gebeurd, meldingen = [], []
        lid = Lid.__new__(Lid)
        rol = {r.id: r for r in (AKKOORD, VRIEND, STAF, HOOG, PROT, TEMPLAR)}
        guild = SimpleNamespace(get_role=rol.get, roles=list(rol.values()),
                                me=SimpleNamespace(top_role=Rol(9, "Bot", 9)), chunked=True,
                                get_member=lambda _i: lid)

        async def geef(*r, **_k):
            if stuk:
                raise discord.HTTPException(SimpleNamespace(status=403, reason=""), "nee")
            gebeurd.append(("+", [x.name for x in r]))

        async def weg(*r, **_k): gebeurd.append(("-", [x.name for x in r]))
        async def log_staff(tekst, *_a, **_k): meldingen.append(tekst)
        async def log(*_a, **_k): pass
        async def lid_op_discord(_i): return bestaand
        async def instellingen(): return inst
        async def rank_tiers(): return TIERS
        async def geef_rsn_op(_lid, rsn):
            gebeurd.append(("rsn", rsn))
            return uitkomst

        inst = Instellingen(test_mode=test_mode, rol_akkoord=akkoord, rol_vrienden=2)
        nep = type("NepLid", (Lid,), {"guild": guild, "id": 7, "display_name": "Piet", "roles": list(rollen),
                                      "add_roles": staticmethod(geef), "remove_roles": staticmethod(weg)})
        lid = nep.__new__(nep)
        opgeslagen = {}

        async def instelling(k): return opgeslagen.get(k)
        async def zet_instelling(k, v): opgeslagen[k] = v
        cog = Landing(None)
        cog.opgeslagen, cog.inst = opgeslagen, inst
        cog.bot = SimpleNamespace(
            guild=lambda: guild, instellingen=instellingen, log_staff=log_staff,
            wom=SimpleNamespace(pauze_resterend=0),
            repo=SimpleNamespace(rank_tiers=rank_tiers, lid_op_discord=lid_op_discord, log=log, instelling=instelling,
                                 zet_instelling=zet_instelling),
            get_cog=lambda naam: SimpleNamespace(geef_rsn_op=geef_rsn_op) if naam == "Koppelen" else None)
        return cog, lid, gebeurd, meldingen
    return maak


async def test_clanlid_krijgt_akkoord_en_protector(opstelling):
    cog, lid, gebeurd, _ = opstelling(Uitkomst(True, "Gelukt"))
    antwoord = await cog.accepteer(lid, "Iron Piet")
    assert "Regels geaccepteerd" in antwoord and "**Protector**" in antwoord
    assert gebeurd == [("rsn", "Iron Piet"), ("+", ["Akkoord regels"]), ("+", ["Protector"])]
    assert "landing_vrienden" not in cog.opgeslagen


async def test_hogere_rank_wel_op_diensttijd_maar_nooit_staff(opstelling):
    lid_ = {"status": "actief", "member_accounts": [{"rsn": "Piet"}]}
    cog, lid, gebeurd, _ = opstelling(bestaand={**lid_, "current_rank": "Templar"})
    await cog.accepteer(lid, "Piet")
    assert gebeurd[-1] == ("+", ["Templar"])
    cog, lid, gebeurd, meldingen = opstelling(bestaand={**lid_, "current_rank": "Captain"})
    await cog.accepteer(lid, "Piet")
    assert gebeurd == [("+", ["Akkoord regels"])] and "in-game Captain" in meldingen[0]
    cog, lid, gebeurd, meldingen = opstelling(bestaand={**lid_, "current_rank": "Templar"}, rollen=[PROT])
    await cog.accepteer(lid, "Piet")
    assert gebeurd == [("+", ["Akkoord regels"])] and not meldingen  # heeft al een rank-rol


async def test_vriend_tot_hij_in_de_clan_zit(opstelling):
    cog, lid, gebeurd, _ = opstelling(Uitkomst(True, "Genoteerd", wacht=True))
    await cog.accepteer(lid, "Iron Piet")
    assert gebeurd[-1] == ("+", ["Akkoord regels", "Vrienden"]) and cog.opgeslagen["landing_vrienden"] == ["7"]
    type(lid).roles = [AKKOORD, VRIEND]
    await cog.ruim_vrienden_op({}, cog.inst)
    assert len(gebeurd) == 2
    await cog.ruim_vrienden_op({"7": "Protector"}, cog.inst)
    assert gebeurd[2:] == [("+", ["Protector"]), ("-", ["Vrienden"])] and cog.opgeslagen["landing_vrienden"] == []


async def test_twee_keer_dezelfde_rol_geeft_geen_vriendenrol(opstelling):
    cog, lid, gebeurd, meldingen = opstelling(Uitkomst(True, "Genoteerd", wacht=True), akkoord=2)
    await cog.accepteer(lid, "Piet")
    assert gebeurd[-1] == ("+", ["Vrienden"]) and "twee verschillende" in meldingen[0]
    assert cog.opgeslagen["landing_vrienden"] == ["7"]


async def test_zonder_goede_rsn_geen_rol(opstelling):
    cog, lid, gebeurd, _ = opstelling(Uitkomst(False, "Die is al van iemand anders."))
    antwoord = await cog.accepteer(lid, "Zezima")
    assert "nog geen toegang" in antwoord and "ticket" in antwoord and gebeurd == [("rsn", "Zezima")]


async def test_al_gekoppeld_hoeft_niet_opnieuw(opstelling):
    cog, lid, gebeurd, _ = opstelling(bestaand={"status": "actief", "member_accounts": [{"rsn": "Piet"}]},
                                      rollen=[PROT])
    assert "al gekoppeld aan **Piet**" in await cog.accepteer(lid, "Iets")
    assert gebeurd == [("+", ["Akkoord regels"])]
    cog, lid, gebeurd, _ = opstelling(bestaand={"status": "verlaten", "member_accounts": [{"rsn": "Piet"}]})
    await cog.accepteer(lid, "Piet")
    assert gebeurd == [("+", ["Akkoord regels", "Vrienden"])]


async def test_staffrol_of_geen_rol_wordt_geweigerd(opstelling):
    for rol in (3, 4, None, 99):
        cog, lid, gebeurd, meldingen = opstelling(Uitkomst(True, "Gelukt"), akkoord=rol)
        assert "Staff heeft een melding" in await cog.accepteer(lid, "Piet")
        await cog.accepteer(lid, "Piet")
        assert gebeurd == [] and len(meldingen) == 1  # blijven klikken geeft geen stapel meldingen


async def test_testmodus_en_mislukte_rol(opstelling):
    cog, lid, gebeurd, _ = opstelling(Uitkomst(True, "Gelukt"), test_mode=True)
    assert "Testmodus" in await cog.accepteer(lid, "Piet") and gebeurd == [("rsn", "Piet")]
    cog, lid, _, meldingen = opstelling(Uitkomst(True, "Gelukt"), stuk=True)
    assert "lukte niet" in await cog.accepteer(lid, "Piet") and "mislukt" in meldingen[0]


def _kanaal(i, naam, zien):
    k = discord.TextChannel.__new__(discord.TextChannel)
    k.id, k.name = i, naam
    nep = type("NepKanaal", (discord.TextChannel,), {
        "permissions_for": lambda self, wie: SimpleNamespace(view_channel=wie != "iedereen" or zien)})
    k = nep.__new__(nep)
    k.id, k.name = i, naam
    return k


async def test_command_plaatst_en_werkt_daarna_bij(monkeypatch):
    opgeslagen, verstuurd, bewerkt, antwoorden = {}, [], [], []
    hier, ticket, chat = _kanaal(10, "regels", True), _kanaal(33, "ticket", False), _kanaal(12, "chat", True)

    async def send(**k):
        verstuurd.append(k)
        return SimpleNamespace(id=500)

    async def edit(**k):
        bewerkt.append(k)
        return SimpleNamespace(id=500)

    type(hier).send = staticmethod(send)
    type(hier).get_partial_message = staticmethod(lambda _i: SimpleNamespace(edit=edit))
    ik = SimpleNamespace(top_role=Rol(9, "Bot", 9), guild_permissions=SimpleNamespace(manage_roles=True))
    kanalen = {k.id: k for k in (hier, ticket, chat)}
    guild = SimpleNamespace(id=1, me=ik, default_role="iedereen", channels=list(kanalen.values()),
                            roles=[AKKOORD, VRIEND],
                            get_channel=kanalen.get, get_role={1: AKKOORD, 2: VRIEND}.get,
                            members=[SimpleNamespace(bot=False, roles=[]), SimpleNamespace(bot=False, roles=[AKKOORD])])

    async def instelling(k): return opgeslagen.get(k)
    async def zet_instelling(k, v): opgeslagen[k] = v
    async def niets(*_a, **_k): pass
    async def leeg(): return {}
    async def antwoord(tekst, **_k): antwoorden.append(tekst)
    async def instellingen(): return Instellingen(rol_akkoord=1, rol_vrienden=2, ticket_kanaal=33)

    cog = Landing(None)
    cog.bot = SimpleNamespace(guild=lambda: guild, instellingen=instellingen, teksten=leeg,
                              repo=SimpleNamespace(instelling=instelling, zet_instelling=zet_instelling, log=niets))
    ctx = SimpleNamespace(guild=guild, channel=hier, author=SimpleNamespace(display_name="Patrick"), defer=niets,
                          interaction=object(),
                          send=antwoord)
    await Landing.landing.callback(cog, ctx)
    knoppen = verstuurd[0]["view"].children
    assert [k.label for k in knoppen] == ["Ik accepteer de regels", "Problemen? Maak een ticket aan"]
    assert knoppen[1].url == "https://discord.com/channels/1/33" and verstuurd[0]["view"].is_persistent()
    assert opgeslagen["landing_bericht"] == {"kanaal": "10", "bericht": "500"}
    assert "geplaatst" in antwoorden[0] and "#chat" in antwoorden[0] and "1 mensen" not in antwoorden[0]
    assert "kunnen #ticket niet zien" in antwoorden[0]
    await Landing.landing.callback(cog, ctx)
    assert len(verstuurd) == len(bewerkt) == 1 and "bijgewerkt" in antwoorden[1]
    assert await cog.link(guild) == "https://discord.com/channels/1/10"
    for bericht_id, over in ((499, True), (500, False)):
        await cog.on_raw_message_delete(SimpleNamespace(guild_id=1, message_id=bericht_id, cached_message=None))
        assert bool(await cog.link(guild)) is over
    ctx.interaction = None
    await Landing.landing.callback(cog, ctx)
    assert len(verstuurd) == 1 and "slash-commando" in antwoorden[-1]


@pytest.mark.parametrize("dm_dicht", [False, True])
async def test_welkomst_dm_wijst_naar_het_landingskanaal(dm_dicht):
    from src.cogs.welkom import Welkom

    verstuurd, in_kanaal = [], []

    async def send(tekst, **k):
        if dm_dicht:
            raise discord.HTTPException(SimpleNamespace(status=403, reason=""), "dicht")
        verstuurd.append((tekst, k))
        return SimpleNamespace(id=1, channel=SimpleNamespace(id=2))

    async def ja(*_a, **_k): return True
    async def leeg(): return {}
    async def link(_g): return "https://discord.com/channels/1/10"
    async def schrijf(tekst, *_a, **_k): return tekst
    async def stuur(*a, **_k): in_kanaal.append(a)

    lid = SimpleNamespace(id=7, mention="<@7>", display_name="Piet", guild=SimpleNamespace(name="VvV"), send=send)
    cog = Welkom.__new__(Welkom)
    cog.bot = SimpleNamespace(teksten=leeg, stuur=stuur, gemini=SimpleNamespace(schrijf_welkom=schrijf),
                              get_cog=lambda _n: SimpleNamespace(link=link),
                              repo=SimpleNamespace(claim_melding=ja, bevestig_melding=ja, log=ja))
    await cog._verwelkom(lid, Instellingen(test_mode=False))
    assert in_kanaal == []  # ook bij dichte DM's geen extra bericht in een kanaal
    if not dm_dicht:
        tekst, k = verstuurd[0]
        assert "accepteer de regels" in tekst and k["embed"] is None
        assert k["view"].children[0].url.endswith("/1/10")


async def test_uit_de_clan_rankrol_eraf_en_vrienden(opstelling):
    cog, _, gebeurd, _ = opstelling(bestaand={"status": "verlaten", "discord_id": "7"}, rollen=(AKKOORD, TEMPLAR))

    async def lid_(_i): return {"discord_id": "7"}
    cog.bot.repo.lid = lid_
    await cog.noteer_vertrek(["m1"])
    await cog.ruim_vertrokken_op(cog.inst, tijdens_sync=True)
    assert gebeurd == [("+", ["Vrienden"]), ("-", ["Templar"])]
    assert cog.opgeslagen["landing_vertrokken"] == []
    assert cog.opgeslagen["landing_vrienden"] == ["7"]  # bij terugkeer volgt de rank-rol weer


async def test_weer_terug_in_de_clan_houdt_zijn_rol(opstelling):
    cog, _, gebeurd, _ = opstelling(bestaand={"status": "actief"}, rollen=(TEMPLAR,))
    cog.opgeslagen["landing_vertrokken"] = ["7"]
    await cog.ruim_vertrokken_op(cog.inst)
    assert gebeurd == [] and cog.opgeslagen["landing_vertrokken"] == []


async def test_mislukt_vertrek_komt_terug(opstelling):
    cog, _, _, meldingen = opstelling(bestaand={"status": "verlaten"}, rollen=(TEMPLAR,), stuk=True)
    cog.opgeslagen["landing_vertrokken"] = ["7"]
    await cog.ruim_vertrokken_op(cog.inst)
    assert cog.opgeslagen["landing_vertrokken"] == ["7"] and meldingen


async def test_vriendenlijst_slaat_net_vertrokken_lid_over(opstelling):
    cog, _, gebeurd, _ = opstelling(bestaand={"status": "verlaten"})
    cog.opgeslagen["landing_vrienden"] = ["7"]
    await cog.ruim_vrienden_op({"7": "Templar"}, cog.inst)  # verouderde momentopname
    assert gebeurd == [] and cog.opgeslagen["landing_vrienden"] == ["7"]


async def test_ontkoppeld_rankrol_eraf_maar_geen_oud_lid(opstelling):
    cog, _, gebeurd, meldingen = opstelling(rollen=(AKKOORD, TEMPLAR, STAF))
    cog.opgeslagen["landing_oud_leden"] = ["7"]
    await cog.noteer_ontkoppeld("7", cog.inst)
    assert gebeurd == [("+", ["Vrienden"]), ("-", ["Templar"])]  # Captain gaf staff zelf: alleen melden
    assert len(meldingen) == 1 and "Captain" in meldingen[0]
    # Anders kreeg diegene met een andere RSN een achievement-rank.
    assert cog.opgeslagen["landing_oud_leden"] == [] and cog.opgeslagen["landing_vrienden"] == ["7"]
    assert cog.opgeslagen["landing_ontkoppeld"] == []


async def test_ontkoppeld_zonder_rankrol_krijgt_niets(opstelling):
    cog, _, gebeurd, _ = opstelling(rollen=())  # nog niet langs de landing
    await cog.noteer_ontkoppeld("7", cog.inst)
    assert gebeurd == [] and "landing_vrienden" not in cog.opgeslagen


async def test_snel_een_andere_rsn_houdt_de_oude_rol_niet(opstelling):
    cog, lid, gebeurd, _ = opstelling(bestaand={"status": "actief", "current_rank": "Protector"},
                                      rollen=(AKKOORD, TEMPLAR))
    cog.opgeslagen["landing_ontkoppeld"] = ["7"]  # de eerste poging lukte niet, en intussen opnieuw gekoppeld
    await cog.ruim_ontkoppeld_op(cog.inst)
    type(lid).roles = [AKKOORD, VRIEND]
    await cog.ruim_vrienden_op({"7": "Protector"}, cog.inst)
    assert gebeurd == [("+", ["Vrienden"]), ("-", ["Templar"]), ("+", ["Protector"]), ("-", ["Vrienden"])]


async def test_mislukt_ontkoppelen_komt_terug(opstelling):
    cog, _, _, _ = opstelling(rollen=(TEMPLAR,), stuk=True)
    await cog.noteer_ontkoppeld("7", cog.inst)
    assert cog.opgeslagen["landing_ontkoppeld"] == ["7"]
