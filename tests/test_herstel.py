"""Er verdwijnt niets en er komt niets dubbel: hangende meldingen, hapering in Discord en rollen uit WOM."""

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import discord
import pytest

from src.bot.herstel import Onbekend, zoek_bericht
from src.cogs.progression import Progressie
from src.cogs.taken import te_laat
from src.services.drop_event_engine import Inlevering, stand
from src.services.instellingen import Instellingen
from src.services.rank_engine import RankTier

NU = datetime(2026, 12, 23, 12, 0, tzinfo=timezone.utc)


def _bericht(i, tekst, auteur=1):
    return SimpleNamespace(id=i, content=tekst, embeds=[], author=SimpleNamespace(id=auteur),
                           channel=SimpleNamespace(id=5))


def _bot(berichten, bezet=(), verboden=False):
    async def history(**_k):
        if verboden:
            raise discord.Forbidden(SimpleNamespace(status=403, reason=""), "nee")
        for m in berichten:
            yield m

    async def kanaal(_i): return SimpleNamespace(history=history)
    async def meldingen_op_bericht(mid): return [{}] if mid in bezet else []
    return SimpleNamespace(_kanaal=kanaal, user=SimpleNamespace(id=1),
                           repo=SimpleNamespace(meldingen_op_bericht=meldingen_op_bericht))


async def test_zoek_eigen_bericht():
    berichten = [_bericht(1, "Zulrah", auteur=2), _bericht(2, "Zulrah"), _bericht(3, "Zulrah week")]
    assert (await zoek_bericht(_bot(berichten), 5, NU, ["Zulrah"])).id == 2
    # Hoort een bericht al bij een andere melding, dan telt het niet mee, behalve bij het dagbericht.
    assert (await zoek_bericht(_bot(berichten, bezet={"2"}), 5, NU, ["Zulrah"])).id == 3
    assert (await zoek_bericht(_bot(berichten, bezet={"2"}), 5, NU, ["Zulrah"], gedeeld=True)).id == 2
    assert await zoek_bericht(_bot(berichten), 5, NU, ["Vorkath"]) is None
    with pytest.raises(Onbekend):
        await zoek_bericht(_bot([], verboden=True), 5, NU, ["Zulrah"])


def _progressie(berichten):
    gebeurd = []
    bot = _bot(berichten)

    async def teksten(): return {}
    async def claims(*_a): return [{"kind": "level_99", "dedupe_key": "99:a:attack", "created_at": NU.isoformat(),
                                    "payload": {"rsn": "Piet", "skill": "attack", "aantal": 1}}]
    async def rank_tiers(): return []
    async def bevestig(sleutel, _k, mid): gebeurd.append(("bevestigd", mid))
    async def stuur(*_a, **_k):
        gebeurd.append(("gestuurd",))
        return _bericht(9, "")
    async def schrijf_99(_f, **k):
        assert k["ai"] is False
        return "Gz"

    bot.teksten, bot.stuur, bot.gemini = teksten, stuur, SimpleNamespace(schrijf_99=schrijf_99)
    bot.repo.hangende_claims, bot.repo.rank_tiers, bot.repo.bevestig_melding = claims, rank_tiers, bevestig
    cog = Progressie.__new__(Progressie)
    cog._sync_slot = asyncio.Lock()
    cog.bot = bot
    inst = Instellingen(test_mode=False)
    inst.kanalen["gz"] = 5
    return cog, inst, gebeurd


async def test_hangende_felicitatie_alsnog_geplaatst():
    cog, inst, gebeurd = _progressie([])
    await cog._herstel_hangende(inst, NU)
    assert gebeurd == [("gestuurd",), ("bevestigd", 9)]


async def test_hangende_felicitatie_die_er_al_staat_komt_niet_dubbel():
    cog, inst, gebeurd = _progressie([_bericht(4, "🎉 99 Attack voor Piet!")])
    await cog._herstel_hangende(inst, NU)
    assert gebeurd == [("bevestigd", 4)]


class Rol:
    managed = False

    def __init__(self, i, naam, positie, **rechten):
        self.id, self.name, self.position, self.permissions = i, naam, positie, discord.Permissions(**rechten)

    def is_default(self): return False
    def __lt__(self, ander): return self.position < ander.position
    def __ge__(self, ander): return self.position >= ander.position


WARDEN, CAPTAIN = Rol(1, "Warden", 1), Rol(2, "Captain", 2)
TIERS = {"Warden": RankTier("Warden", 60, 365, True, False, "1"),
         "Captain": RankTier("Captain", 170, None, False, True, "2")}


async def _zet_rol(van, naar, rollen, uit_wom, tiers=TIERS, extra=()):
    gebeurd = []

    async def add(r, **_k): gebeurd.append(("+", r.name))
    async def weg(r, **_k): gebeurd.append(("-", r.name))
    async def log_staff(tekst, *_a, **_k): gebeurd.append(("melding",))
    lid = SimpleNamespace(display_name="Piet", roles=list(rollen), add_roles=add, remove_roles=weg)
    alle = {r.id: r for r in (WARDEN, CAPTAIN, *extra)}
    guild = SimpleNamespace(get_role=alle.get, roles=list(alle.values()), get_member=lambda _i: lid,
                            me=SimpleNamespace(top_role=Rol(9, "Bot", 9)))
    cog = Progressie.__new__(Progressie)
    cog.bot = SimpleNamespace(guild=lambda: guild, log_staff=log_staff)
    await cog._zet_rol(7, van, naar, tiers, Instellingen(), uit_wom=uit_wom)
    return gebeurd


async def test_wom_deelt_geen_staffrol_uit():
    assert await _zet_rol("Warden", "Captain", [WARDEN], True) == []
    # Ook als staff de rank zelf kiest, geeft de bot geen staffrol; de rank-rol die er zit blijft.
    assert await _zet_rol("Warden", "Captain", [WARDEN], False) == []
    # Verlaging in-game haalt de staffrol wel weg.
    assert await _zet_rol("Captain", "Warden", [CAPTAIN], True) == [("+", "Warden"), ("-", "Captain")]


@pytest.mark.parametrize("positie", [3, 20])  # onder en boven de bot
async def test_owner_rol_raakt_de_bot_nooit_aan(positie):
    owner = Rol(3, "Owner", positie)
    tiers = {**TIERS, "Owner": RankTier("Owner", 200, None, False, True, "3")}
    for van, naar, rollen in (("Warden", "Owner", [WARDEN]), ("Warden", "Owner", [owner]),
                              ("Owner", "Warden", [owner])):
        gebeurd = await _zet_rol(van, naar, rollen, True, tiers, [owner])
        assert gebeurd == ([("+", "Warden")] if naar == "Warden" else [])


async def test_staffrol_boven_de_bot_geeft_geen_melding():
    hoog = Rol(2, "Captain", 20)
    assert await _zet_rol("Warden", "Captain", [WARDEN], True, extra=[hoog]) == []


async def test_gewone_rol_boven_de_bot_meldt_nog_wel():
    hoog = Rol(1, "Warden", 20)
    assert await _zet_rol("Captain", "Warden", [], True, extra=[hoog]) == [("melding",)]


def test_zelfde_speler_twee_keer_is_een_regel():
    inl = [Inlevering("discord:1", "Piet", (("Dharok's helm", 1),), NU),
           Inlevering("lid:2", "piet", (("Verac's helm", 1),), NU + timedelta(minutes=5))]
    regels = stand(inl, {})
    assert len(regels) == 1 and regels[0].items == 2


def test_ingepland_te_laat():
    assert not te_laat(None, NU)
    assert not te_laat((NU - timedelta(hours=1)).isoformat(), NU)
    assert te_laat((NU - timedelta(hours=3)).isoformat(), NU)


async def test_herstel_rankup_koppelt_niet_aan_een_naam_die_erop_lijkt():
    teksten = {"rankup": "**{rsn}**: {van} → **{naar}**"}
    ander = _bericht(3, "1 rank-up\n**Jantje**: Warden → **Captain**")
    regel = Progressie._rankup_versies({"rsn": "Jan", "van": "Warden", "naar": "Captain"}, teksten)[0]

    async def zoek():
        return await zoek_bericht(_bot([ander]), 5, NU, ["rank-up"], gedeeld=True,
                                  past=lambda t: f"\n{regel}\n" in f"\n{t}\n")
    assert await zoek() is None
    ander.content += "\n**Jan**: Warden → **Captain**"
    assert (await zoek()).id == 3
