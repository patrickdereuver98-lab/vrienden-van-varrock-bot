"""Verzendlog: elk bericht en elke DM die de bot verstuurt, komt in het dashboard.

De cog luistert naar de eigen berichten van de bot, dus ook nieuwe verzendplekken komen vanzelf in
het log. Antwoorden die alleen de vrager ziet (ephemeral) tellen niet mee. Er gaat niets extra's
naar Discord.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands, tasks

from src.bot.vvv_bot import VvvBot
from src.services.verzendlog_engine import BEWAAR_DAGEN, bericht_tekst

log = logging.getLogger(__name__)

# Alleen echte berichten: geen "de bot heeft een bericht vastgepind" en dergelijke.
SOORTEN = (discord.MessageType.default, discord.MessageType.reply,
           discord.MessageType.chat_input_command, discord.MessageType.context_menu_command)


class Verzendlog(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self.opruimen.start()

    def cog_unload(self) -> None:
        self.opruimen.cancel()

    def _eigen(self, bericht: discord.Message) -> bool:
        return (self.bot.user is not None and bericht.author.id == self.bot.user.id
                and bericht.type in SOORTEN and not bericht.flags.ephemeral)

    @commands.Cog.listener()
    async def on_message(self, bericht: discord.Message) -> None:
        # `loading` = "de bot denkt na"; de echte tekst volgt als bewerking.
        if self._eigen(bericht) and not bericht.flags.loading:
            await self._bewaar(bericht)

    @commands.Cog.listener()
    async def on_raw_message_edit(self, payload: discord.RawMessageUpdateEvent) -> None:
        data = payload.data
        if self.bot.user is None or str((data.get("author") or {}).get("id")) != str(self.bot.user.id):
            return
        oud = payload.cached_message
        if oud is not None and oud.flags.loading:  # het antwoord na "de bot denkt na"
            if self._eigen(payload.message) and not oud.flags.ephemeral:
                await self._bewaar(payload.message)
            return
        if not data.get("edited_timestamp"):  # vastpinnen en linkvoorbeelden zijn geen bewerking
            return
        tekst = bericht_tekst(data.get("content"), data.get("embeds") or [],
                              [a.get("filename", "") for a in data.get("attachments") or []])
        try:
            bekend = await self.bot.repo.werk_verzonden_bij(str(payload.message_id), tekst, data["edited_timestamp"])
        except Exception as fout:
            log.warning("Verzendlog niet bijgewerkt: %s", type(fout).__name__)
            return
        # Een oud scorebord of bord dat nog bijgewerkt wordt, hoort er ook in te staan.
        if not bekend and self._eigen(payload.message):
            await self._bewaar(payload.message, data["edited_timestamp"])

    async def _bewaar(self, bericht: discord.Message, bewerkt_op: str | None = None) -> None:
        try:
            kanaal = bericht.channel
            dm = isinstance(kanaal, discord.DMChannel)
            ontvanger = await self._ontvanger(kanaal) if dm else None
            await self.bot.repo.bewaar_verzonden({
                "message_id": str(bericht.id),
                "created_at": bericht.created_at.isoformat(),
                "bewerkt_op": bewerkt_op,
                "soort": "dm" if dm else "kanaal",
                "kanaal_id": str(kanaal.id),
                "kanaal_naam": None if dm else getattr(kanaal, "name", None),
                "ontvanger_id": str(ontvanger.id) if ontvanger else None,
                "ontvanger_naam": ontvanger.display_name if ontvanger else None,
                "tekst": bericht_tekst(bericht.content, [e.to_dict() for e in bericht.embeds],
                                       [a.filename for a in bericht.attachments]),
            })
        except Exception as fout:  # het log mag nooit iets anders ophouden
            log.warning("Verzendlog niet opgeslagen: %s", type(fout).__name__)

    async def _ontvanger(self, kanaal: discord.DMChannel) -> discord.abc.User | None:
        if kanaal.recipient is not None:
            return kanaal.recipient
        vers = await self.bot.fetch_channel(kanaal.id)
        return getattr(vers, "recipient", None)

    @tasks.loop(hours=24)
    async def opruimen(self) -> None:
        try:
            await self.bot.repo.ruim_verzonden_op(datetime.now(timezone.utc) - timedelta(days=BEWAAR_DAGEN))
        except Exception as fout:
            log.warning("Verzendlog niet opgeruimd: %s", type(fout).__name__)

    @opruimen.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Verzendlog(bot))
