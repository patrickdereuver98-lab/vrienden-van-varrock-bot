"""De bot-klasse met gedeelde services en hulpfuncties voor berichten."""

from __future__ import annotations

import contextlib
import logging
from datetime import datetime, timezone

import discord
from discord import app_commands
from discord.ext import commands

from src.config import Config
from src.db.repository import Repository
from src.services.demper import Demper
from src.services.event_engine import met_ping
from src.services.gemini_writer import GeminiWriter
from src.services.instellingen import PREFIX_STANDAARD, Instellingen
from src.services.wom_client import WomClient

log = logging.getLogger(__name__)

COGS = ("src.cogs.admin", "src.cogs.linking", "src.cogs.progression", "src.cogs.events",
        "src.cogs.welkom", "src.cogs.leaderboard", "src.cogs.taken", "src.cogs.polls",
        "src.cogs.bingo", "src.cogs.bewaking", "src.cogs.drop_events", "src.cogs.snelmenu",
        "src.cogs.dms", "src.cogs.koppelvoorstel", "src.cogs.landing", "src.cogs.wiel",
        "src.cogs.clanpot", "src.cogs.verzendlog", "src.cogs.ledenlogin", "src.cogs.backup",
        "src.cogs.spaarpot_export")
VVV_KLEUR = discord.Colour.from_rgb(201, 162, 39)


class VvvBot(commands.Bot):
    def __init__(self, config: Config, repo: Repository, wom: WomClient, gemini: GeminiWriter) -> None:
        intents = discord.Intents.default()
        # Nodig voor on_member_join (welkomstbericht). Zet "Server Members Intent"
        # aan in de Discord Developer Portal, anders weigert Discord de verbinding.
        intents.members = True
        # Nodig voor prefix-commando's (bv. `!status`). Zet "Message Content Intent" aan.
        intents.message_content = True
        super().__init__(command_prefix=VvvBot._prefixen, intents=intents, help_command=None,
                         case_insensitive=True)
        self.prefix = PREFIX_STANDAARD  # bijgewerkt door pas_identiteit_toe()
        self.config = config
        self.repo = repo
        self.wom = wom
        # Eén demper voor alle WOM-storingsmeldingen (sync én events): hooguit één melding per uur.
        self.wom_demper = Demper()
        self.gemini = gemini
        self._ai_hersteld = False
        self.gestart_op = datetime.now(timezone.utc)
        self.vorige_hartslag: datetime | None = None  # voor de "was offline"-melding na een herstart
        self.actieve_server: int | None = None  # uit het dashboard; zie guild_id()

    async def setup_hook(self) -> None:
        # Vóór de eerste nieuwe hartslag: hoe lang waren we weg?
        try:
            self.vorige_hartslag = await self.repo.vorige_hartslag()
        except Exception as fout:
            log.warning("Vorige hartslag niet gelezen: %s", type(fout).__name__)
        try:  # vóór de command-sync, zodat die meteen naar de gekozen server gaat
            self.actieve_server = (await self.instellingen()).actieve_server
        except Exception as fout:
            log.warning("Actieve server niet gelezen: %s", type(fout).__name__)
        for cog in COGS:
            await self.load_extension(cog)
        await self.sync_commands()

    async def sync_commands(self) -> int:
        """Registreer de slash-commands bij Discord (server-specifiek als er een server gekozen is)."""
        if gid := self.guild_id():
            guild = discord.Object(id=gid)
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
        await self.pas_identiteit_toe(await self.instellingen())

    # ------------------------------------------------------------------ prefix en bijnaam
    @staticmethod
    def _prefixen(bot: VvvBot, bericht: discord.Message) -> list[str]:
        # Synchroon en zonder database: dit draait voor elk bericht in de server.
        return commands.when_mentioned_or(bot.prefix)(bot, bericht)

    async def pas_identiteit_toe(self, inst: Instellingen) -> None:
        """Neem prefix en actieve server over en zet de bijnaam in de server als die afwijkt."""
        self.prefix = inst.prefix
        await self.wissel_server(inst.actieve_server)
        guild = self.guild()
        if guild is None or guild.me is None or guild.me.nick == inst.bijnaam:
            return
        try:
            await guild.me.edit(nick=inst.bijnaam)
            log.info("Bijnaam aangepast naar %r", inst.bijnaam)
        except discord.HTTPException as fout:
            log.warning("Bijnaam aanpassen mislukt (rechten?): %s", fout)

    async def on_command_error(self, ctx: commands.Context, fout: commands.CommandError) -> None:
        """Nette foutmeldingen voor slash- én prefix-commando's."""
        if isinstance(fout, commands.CommandNotFound):
            return
        if isinstance(fout, commands.HybridCommandError):
            fout = fout.original
        if isinstance(fout, (commands.MissingPermissions, app_commands.MissingPermissions,
                             commands.CheckFailure, app_commands.CheckFailure)):
            tekst = "Dit commando is alleen voor staff."
        elif isinstance(fout, commands.MissingRequiredArgument):
            tekst = f"Er ontbreekt iets: `{fout.param.name}`. {_gebruik(ctx)}"
        elif isinstance(fout, (commands.BadArgument, commands.BadUnionArgument, commands.ArgumentParsingError)):
            tekst = f"Dat begreep ik niet: {fout}\n{_gebruik(ctx)}\nTip: zet tekst met spaties tussen aanhalingstekens."
        else:
            log.error("Fout in commando %s", ctx.command, exc_info=fout)
            tekst = "Er ging iets mis. Probeer het later opnieuw."
        with contextlib.suppress(discord.HTTPException):
            await ctx.send(tekst, ephemeral=True)

    # ------------------------------------------------------------------ hulpfuncties
    async def instellingen(self) -> Instellingen:
        inst = await self.repo.instellingen()
        # De AI-grenzen uit het dashboard gelden direct voor elke volgende aanroep.
        self.gemini.budget.stel_in(inst.ai_max_per_dag, inst.ai_max_per_minuut)
        if not self._ai_hersteld:
            self.gemini.budget.herstel(inst.ai_gebruik, datetime.now(timezone.utc))
            self._ai_hersteld = True
        return inst

    async def bewaar_ai_gebruik(self) -> None:
        """Teller van vandaag opslaan (overleeft een herstart en is zichtbaar in het dashboard)."""
        budget = self.gemini.budget
        if budget.gewijzigd:
            budget.gewijzigd = False
            await self.repo.zet_instelling("ai_gebruik", budget.stand())

    def guild_id(self) -> int | None:
        """De server waarin de bot werkt: de keuze uit het dashboard, anders DISCORD_GUILD_ID."""
        return self.actieve_server or self.config.discord_guild_id

    def guild(self) -> discord.Guild | None:
        if gid := self.guild_id():
            return self.get_guild(gid)
        return self.guilds[0] if self.guilds else None

    async def wissel_server(self, nieuw: int | None) -> bool:
        """Andere server gekozen in het dashboard: commands daarheen en de kanaallijst vernieuwen."""
        if nieuw == self.actieve_server:
            return False
        oud = self.guild()
        self.actieve_server = nieuw
        guild = self.guild()
        log.info("Actieve server gewijzigd naar %s", guild.name if guild else nieuw)
        with contextlib.suppress(Exception):
            await self.sync_commands()
        polls = self.get_cog("Polls")
        if polls is not None:
            with contextlib.suppress(Exception):
                await polls.ververs_serverlijsten()
        with contextlib.suppress(Exception):
            await self.repo.log(
                f"🔀 Bot werkt nu in {guild.name if guild else 'een server waar hij (nog) niet in zit'}"
                + (f" (was {oud.name})" if oud else ""), "info", door="dashboard", actie="bot.server")
        return True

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
                    instellingen: Instellingen | None = None,
                    bestand: discord.File | None = None,
                    view: discord.ui.View | None = None, ping_rol: str = "") -> discord.Message | None:
        """Stuur een bericht naar het kanaal voor `soort` (testmodus-routing inbegrepen)."""
        inst = instellingen or await self.instellingen()
        kanaal = await self._kanaal(inst.kanaal_voor(soort))
        if kanaal is None:
            log.warning("Geen kanaal ingesteld voor '%s' (testmodus=%s)", soort, inst.test_mode)
            return None
        if inst.test_mode and soort != "bot_logs" and inhoud:
            inhoud = f"🧪 *[testmodus → #{soort}]*\n{inhoud}"[:2000]
        # Alleen de gekozen rol mag gepingd worden, en in testmodus niemand.
        rollen: bool | list[discord.Object] = False
        if ping_rol.isdigit() and not inst.test_mode:
            inhoud = met_ping(inhoud or "", ping_rol)
            rollen = [discord.Object(id=int(ping_rol))]
        try:
            return await kanaal.send(
                content=inhoud, embed=embed, file=bestand, view=view,
                allowed_mentions=discord.AllowedMentions(users=not inst.test_mode, roles=rollen, everyone=False),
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


def _gebruik(ctx: commands.Context) -> str:
    commando = f"{ctx.clean_prefix}{ctx.command.qualified_name} {ctx.command.signature}".strip()
    return f"Gebruik: `{commando}`"


def embed(titel: str, beschrijving: str | None = None) -> discord.Embed:
    return discord.Embed(title=titel, description=beschrijving, colour=VVV_KLEUR)
