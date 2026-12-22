"""Koppeling met het dashboard: hartslag en de takenwachtrij (`bot_opdrachten`).

Het dashboard zet een opdracht klaar; deze cog pakt hem binnen 30 seconden op,
voert hem uit en schrijft het resultaat terug (en in het logboek).
"""

from __future__ import annotations

import logging
import math

import discord
from discord.ext import commands, tasks

from src.bot.vvv_bot import VvvBot
from src.db.repository import event_uit_rij

log = logging.getLogger(__name__)

OPDRACHT_LABELS = {
    "wom_sync": "WOM-sync",
    "rankcheck": "rank-check",
    "commands_sync": "slash-commands opnieuw registreren",
    "test_bericht": "testbericht",
    "event_bericht": "eventbericht met AI",
    "bericht_sturen": "bericht plaatsen",
    "stemmen_tellen": "stemmen tellen",
    "stem_uitslag": "uitslag onder stembericht zetten",
    "rol_sync": "Discord-rol bijwerken",
    "rank_vinken": "rank-ups afvinken",
    "bingo_kaart": "bingokaart plaatsen",
    "bingo_lezen": "bingokaart laten lezen",
    "bingo_kanalen": "teamkanalen van de bingo",
    "server_lijsten": "kanalen en rollen ophalen",
    "event_bijwerken": "event bijwerken in Discord",
}


class Taken(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self._hersteld = False
        self.ronde.start()

    def cog_unload(self) -> None:
        self.ronde.cancel()

    @tasks.loop(seconds=30)
    async def ronde(self) -> None:
        try:
            if not self._hersteld:
                await self.bot.repo.herstel_hangende_opdrachten()
                self._hersteld = True
            await self._hartslag()
            await self.bot.bewaar_ai_gebruik()
            # Prefix en bijnaam uit het dashboard binnen 30 seconden doorvoeren.
            await self.bot.pas_identiteit_toe(await self.bot.instellingen())
            for opdracht in await self.bot.repo.wachtende_opdrachten():
                if await self.bot.repo.claim_opdracht(opdracht["id"]):
                    await self._voer_uit(opdracht)
        except Exception:
            log.exception("Takenronde mislukt")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    async def _hartslag(self) -> None:
        guild = self.bot.guild()
        await self.bot.repo.hartslag({
            "gestart_op": self.bot.gestart_op.isoformat(),
            "latency_ms": round(self.bot.latency * 1000) if math.isfinite(self.bot.latency) else None,
            "guild_naam": guild.name if guild else None,
            "guild_id": str(guild.id) if guild else None,
            "application_id": str(self.bot.application_id) if self.bot.application_id else None,
            "servers": [{"id": str(g.id), "naam": g.name} for g in self.bot.guilds],
            "gemini_actief": self.bot.gemini.actief,
            "wom_api_key": bool(self.bot.config.wom_api_key),
            "aantal_commands": len(self.bot.tree.get_commands()),
        })

    async def _voer_uit(self, opdracht: dict) -> None:
        soort = opdracht["soort"]
        label = OPDRACHT_LABELS.get(soort, soort)
        door = opdracht.get("aangevraagd_door") or "dashboard"
        try:
            resultaat = await self._resultaat(soort, opdracht.get("payload") or {})
            ok = True
        except Exception as fout:
            log.exception("Opdracht %s mislukt", soort)
            resultaat, ok = f"Mislukt: {fout}" if str(fout) else f"Mislukt: {type(fout).__name__}", False
        await self.bot.repo.rond_opdracht_af(opdracht["id"], ok, resultaat)
        await self.bot.repo.log(f"🛠️ {label}: {resultaat}"[:2000], "info" if ok else "fout",
                                door=door, actie=f"taak.{soort}")

    async def _vink_rankups(self, ids: list[int]) -> str:
        """Zet ✅ onder rank-up-berichten die in het dashboard zijn afgevinkt."""
        gelukt = 0
        gezien: set[str] = set()
        for m in await self.bot.repo.meldingen(ids):
            if not (m.get("channel_id") and m.get("message_id")) or m["message_id"] in gezien:
                continue
            gezien.add(m["message_id"])
            # Een dagbericht bevat meerdere rank-ups: pas ✅ als ze allemaal zijn afgevinkt.
            if any(not o.get("afgevinkt_op") for o in await self.bot.repo.meldingen_op_bericht(m["message_id"])):
                continue
            kanaal = self.bot.get_channel(int(m["channel_id"]))
            if not isinstance(kanaal, discord.abc.Messageable):
                continue
            try:
                await kanaal.get_partial_message(int(m["message_id"])).add_reaction("✅")
                gelukt += 1
            except discord.HTTPException as fout:
                log.warning("✅ zetten mislukt op %s: %s", m["message_id"], fout)
        return f"{len(ids)} rank-ups afgevinkt, ✅ gezet onder {gelukt} Discord-bericht(en)."

    async def _resultaat(self, soort: str, payload: dict) -> str:
        inst = await self.bot.instellingen()
        progressie = self.bot.get_cog("Progressie")
        if soort in ("wom_sync", "rankcheck") and progressie is None:
            raise RuntimeError("de progressie-module is niet geladen")
        if soort == "wom_sync":
            return await progressie.volledige_sync(inst)
        if soort == "rank_vinken":
            return await self._vink_rankups([int(i) for i in payload.get("ids") or []])
        if soort == "rol_sync":
            if progressie is None:
                raise RuntimeError("de progressie-module is niet geladen")
            return await progressie.zet_rol_voor_lid(str(payload.get("member_id") or ""),
                                                     payload.get("van") or None, inst)
        if soort == "rankcheck":
            return await progressie.rankcheck(inst)
        if soort == "commands_sync":
            return f"{await self.bot.sync_commands()} slash-commands geregistreerd."
        if soort == "test_bericht":
            bericht = await self.bot.stuur("bot_logs", "👋 Testbericht vanuit het dashboard: de bot werkt.",
                                           instellingen=inst)
            if bericht is None:
                raise RuntimeError("geen #bot-logs-kanaal ingesteld")
            return f"Verstuurd naar #{getattr(bericht.channel, 'name', 'bot-logs')}."
        if soort == "event_bericht":
            events = self.bot.get_cog("Events")
            if events is None:
                raise RuntimeError("de events-module is niet geladen")
            rij = await self.bot.repo.event(str(payload.get("event_id") or ""))
            if rij is None:
                raise RuntimeError("event niet gevonden")
            bericht = await events.plaats_bericht(event_uit_rij(rij), payload.get("wens") or None, inst)
            if bericht is None:
                raise RuntimeError("geen kanaal ingesteld (in testmodus: #test)")
            return f"Geplaatst in #{getattr(bericht.channel, 'name', 'events')}."
        if soort in ("bericht_sturen", "stemmen_tellen", "stem_uitslag"):
            polls = self.bot.get_cog("Polls")
            if polls is None:
                raise RuntimeError("de polls-module is niet geladen")
            bericht_id = str(payload.get("bericht_id") or "")
            if soort == "bericht_sturen":
                return await polls.plaats(bericht_id, inst)
            return await (polls.tel(bericht_id) if soort == "stemmen_tellen" else polls.uitslag(bericht_id))
        if soort == "bingo_kaart":
            bingo = self.bot.get_cog("Bingo")
            if bingo is None:
                raise RuntimeError("de bingo-module is niet geladen")
            return await bingo.plaats_kaart(payload, inst)
        if soort == "bingo_kanalen":
            bingo = self.bot.get_cog("Bingo")
            if bingo is None:
                raise RuntimeError("de bingo-module is niet geladen")
            return await bingo.teamkanalen(payload, inst)
        if soort == "bingo_lezen":
            bingo = self.bot.get_cog("Bingo")
            if bingo is None:
                raise RuntimeError("de bingo-module is niet geladen")
            return await bingo.lees_kaart(payload)
        if soort == "server_lijsten":
            polls = self.bot.get_cog("Polls")
            if polls is None:
                raise RuntimeError("de polls-module is niet geladen")
            return await polls.ververs_serverlijsten()
        if soort == "event_bijwerken":
            events = self.bot.get_cog("Events")
            if events is None:
                raise RuntimeError("de events-module is niet geladen")
            rij = await self.bot.repo.event(str(payload.get("event_id") or ""))
            if rij is None:
                raise RuntimeError("event niet gevonden")
            return await events.werk_discord_bij(rij, inst)
        raise ValueError(f"onbekende opdracht '{soort}'")


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Taken(bot))
