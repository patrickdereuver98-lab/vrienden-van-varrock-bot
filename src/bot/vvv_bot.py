"""De bot-klasse met gedeelde services en hulpfuncties voor berichten."""

from __future__ import annotations

import logging
from datetime import datetime, timezone

import discord
from discord.ext import commands

from src.config import Config
from src.db.repository import Repository
from src.services.gemini_writer import GeminiWriter
from src.services.instellingen import Instellingen
from src.services.wom_client import WomClient

log = logging.getLogger(__name__)

COGS = ("src.cogs.admin", "src.cogs.linking", "src.cogs.progression", "src.cogs.events",
        "src.cogs.welkom", "src.cogs.leaderboard", "src.cogs.taken")
VVV_KLEUR = discord.Colour.from_rgb(201, 162, 39)


class VvvBot(commands.Bot):
    def __init__(self, config: Config, repo: Repository, wom: WomClient, gemini: GeminiWriter) -> None:
        intents = discord.Intents.default()
        # Nodig voor on_member_join (welkomstbericht). Zet "Server Members Intent"
        # aan in de Discord Developer Portal, anders weigert Discord de verbinding.
        intents.members = True
        super().__init__(command_prefix=commands.when_mentioned, intents=intents, help_command=None)
        self.config = config
        self.repo = repo
        self.wom = wom
        self.gemini = gemini
        self.gestart_op = datetime.now(timezone.utc)

    async def setup_hook(self) -> None:
        for cog in COGS:
            await self.load_extension(cog)
        await self.sync_commands()

    async def sync_commands(self) -> int:
        """Registreer de slash-commands bij Discord (server-specifiek als DISCORD_GUILD_ID is gezet)."""
        if self.config.discord_guild_id:
            guild = discord.Object(id=self.config.discord_guild_id)
            self.tree.copy_global_to(guild=guild)
            gesynct = await self.tree.sync(guild=guild)
        else:
            gesynct = await self.tree.sync()
        log.info("%d slash-commands gesynchroniseerd", len(gesynct))
        return len(gesynct)

    async def close(self) -> None:
        await self.wom.sluit()
        await super().close()

    async def on_ready(self) -> None:
        log.info("Ingelogd als %s", self.user)

    # ------------------------------------------------------------------ hulpfuncties
    async def instellingen(self) -> Instellingen:
        return await self.repo.instellingen()

    def guild(self) -> discord.Guild | None:
        if self.config.discord_guild_id:
            return self.get_guild(self.config.discord_guild_id)
        return self.guilds[0] if self.guilds else None

    async def _kanaal(self, kanaal_id: int | None) -> discord.abc.Messageable | None:
        if not kanaal_id:
            return None
        kanaal = self.get_channel(kanaal_id)
        if kanaal is None:
            try:
                kanaal = await self.fetch_channel(kanaal_id)
            except discord.HTTPException:
                return None
        return kanaal if isinstance(kanaal, discord.abc.Messageable) else None

    async def stuur(self, soort: str, inhoud: str | None = None, embed: discord.Embed | None = None,
                    instellingen: Instellingen | None = None) -> discord.Message | None:
        """Stuur een bericht naar het kanaal voor `soort` (testmodus-routing inbegrepen)."""
        inst = instellingen or await self.instellingen()
        kanaal = await self._kanaal(inst.kanaal_voor(soort))
        if kanaal is None:
            log.warning("Geen kanaal ingesteld voor '%s' (testmodus=%s)", soort, inst.test_mode)
            return None
        if inst.test_mode and soort != "bot_logs" and inhoud:
            inhoud = f"🧪 *[testmodus → #{soort}]*\n{inhoud}"
        try:
            return await kanaal.send(
                content=inhoud, embed=embed,
                allowed_mentions=discord.AllowedMentions(users=not inst.test_mode, roles=False, everyone=False),
            )
        except discord.HTTPException as fout:
            log.error("Versturen naar '%s' mislukt: %s", soort, fout)
            return None

    async def teksten(self) -> dict[str, str]:
        return await self.repo.teksten()

    async def log_staff(self, tekst: str, instellingen: Instellingen | None = None,
                        niveau: str = "info") -> None:
        """Korte regel in #bot-logs én in het logboek van het dashboard."""
        await self.repo.log(tekst, niveau)
        await self.stuur("bot_logs", tekst[:1900], instellingen=instellingen)


def embed(titel: str, beschrijving: str | None = None) -> discord.Embed:
    return discord.Embed(title=titel, description=beschrijving, colour=VVV_KLEUR)
