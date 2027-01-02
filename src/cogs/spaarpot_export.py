"""Eenmalige uitlees van #spaarpot, voor de top donateurs. Plaatst en telt niets.

Zet `bot_settings.spaarpot_export_vraag` op `{"maanden": 3}` en de bot schrijft binnen een minuut alle berichten
van die periode (afzender, tekst en links naar de screenshots) in `bot_settings.spaarpot_export`. De screenshots
worden daarna buiten de bot nagekeken, zodat dit het AI-budget niet raakt en de stand van de clanpot niet verandert.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands, tasks

from src.bot.vvv_bot import VvvBot

log = logging.getLogger(__name__)

VRAAG = "spaarpot_export_vraag"
UITKOMST = "spaarpot_export"


class SpaarpotExport(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self.ronde.start()

    def cog_unload(self) -> None:
        self.ronde.cancel()

    async def voer_uit(self, nu: datetime) -> None:
        vraag = await self.bot.repo.instelling(VRAAG)
        if not isinstance(vraag, dict):
            return
        kanaal = await self.bot._kanaal((await self.bot.instellingen()).kanalen.get("clanpot"))
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            return
        sinds = nu - timedelta(days=31 * int(vraag.get("maanden") or 3))
        berichten = [{
            "id": str(m.id), "op": m.created_at.isoformat(), "door": m.author.display_name, "bot": m.author.bot,
            "tekst": m.content, "bijlagen": [a.url for a in m.attachments],
            "reacties": [str(r.emoji) for r in m.reactions],
        } async for m in kanaal.history(after=sinds, oldest_first=True, limit=None)]
        await self.bot.repo.zet_instelling(UITKOMST, {
            "op": nu.isoformat(), "sinds": sinds.isoformat(), "berichten": berichten})
        await self.bot.repo.zet_instelling(VRAAG, False)  # de kolom is not null
        log.info("Spaarpot-uitlees: %s berichten sinds %s", len(berichten), sinds.date())

    @tasks.loop(minutes=1)
    async def ronde(self) -> None:
        try:
            await self.voer_uit(datetime.now(timezone.utc))
        except Exception:
            log.exception("Spaarpot-uitlees mislukt")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(SpaarpotExport(bot))
