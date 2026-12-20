"""Snelmenu, delen-knop en koppelknop (zonder Discord-verbinding)."""

import asyncio
from types import SimpleNamespace

from src.bot.knoppen import KOPPEL_ID, DeelKnop, GeenInhoud, KoppelKnop, Snelmenu, stuur_met_delen
from src.bot.vvv_bot import COGS, VvvBot
from src.config import Config


class _Ctx:
    def __init__(self, slash: bool) -> None:
        self.interaction = object() if slash else None
        self.author = SimpleNamespace(id=42)
        self.verstuurd: list[dict] = []
        self.uitgesteld: list[bool] = []

    async def defer(self, ephemeral: bool = False) -> None:
        self.uitgesteld.append(ephemeral)

    async def send(self, *args, **kwargs) -> None:
        if args:
            kwargs["content"] = args[0]
        self.verstuurd.append(kwargs)


async def _kaart() -> dict:
    return {"content": "kaart"}


async def _leeg() -> dict:
    raise GeenInhoud("Er loopt nu geen bingo.")


def test_slash_eerst_alleen_voor_jou_met_deelknop():
    async def run():
        ctx = _Ctx(slash=True)
        await stuur_met_delen(ctx, _kaart)
        return ctx

    ctx = asyncio.run(run())
    [bericht] = ctx.verstuurd
    assert bericht["content"] == "kaart" and bericht["ephemeral"] is True
    assert isinstance(bericht["view"], DeelKnop) and bericht["view"].eigenaar_id == 42


def test_prefix_gewoon_in_het_kanaal():
    async def run():
        ctx = _Ctx(slash=False)
        await stuur_met_delen(ctx, _kaart)
        return ctx

    [bericht] = asyncio.run(run()).verstuurd
    assert bericht["content"] == "kaart" and "view" not in bericht and "ephemeral" not in bericht


def test_niets_te_tonen_geeft_melding_zonder_knop():
    async def run():
        ctx = _Ctx(slash=True)
        await stuur_met_delen(ctx, _leeg)
        return ctx

    [bericht] = asyncio.run(run()).verstuurd
    assert bericht == {"content": "Er loopt nu geen bingo.", "ephemeral": True}


def test_koppelknop_blijft_werken_na_herstart():
    async def run():
        async def koppel(_gebruiker, _rsn):
            return "ok"
        return KoppelKnop(koppel)

    knop = asyncio.run(run())
    assert knop.timeout is None and knop.is_persistent()
    assert [k.custom_id for k in knop.children] == [KOPPEL_ID]


def test_snelmenu_heeft_alle_knoppen_na_laden():
    async def laad():
        config = Config("x", None, "https://x.supabase.co", "s", None, "gemini-2.5-flash", None, "test", "INFO")
        bot = VvvBot(config, repo=None, wom=None, gemini=None)
        for cog in COGS:
            await bot.load_extension(cog)
        keuzes = bot.get_cog("Snelmenu").keuzes()
        menu = Snelmenu(1, keuzes)
        for cog in list(bot.cogs):
            await bot.remove_cog(cog)
        return keuzes, menu

    keuzes, menu = asyncio.run(laad())
    assert [k.label for k in keuzes] == ["Mijn rank", "Events", "Bingokaart", "Top 10", "Regels", "Alle commando's"]
    assert len(menu.children) == 6 and {k.row for k in menu.children} == {0, 1}
