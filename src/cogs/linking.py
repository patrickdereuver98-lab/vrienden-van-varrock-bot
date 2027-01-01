"""Accountkoppeling: koppel, ontkoppel, mijnrank en staff-commando's voor leden (slash en prefix)."""

from __future__ import annotations

import time
from datetime import datetime

import discord
from discord import app_commands
from discord.ext import commands

from src.bot.commando import is_staff_lid, staff
from src.bot.knoppen import KoppelKnop
from src.bot.vvv_bot import VvvBot, embed
from src.services import koppel_service, sync_service
from src.services.event_engine import lokale_datum
from src.services.rank_engine import komende_rankups_tekst


class Koppelen(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self._kandidaten: list[koppel_service.RsnKandidaat] = []
        self._kandidaten_tijd = 0.0

    async def _rsn_keuzes(self, huidig: str, *, alleen_vrij: bool) -> list[app_commands.Choice[str]]:
        """RSN's aanvullen; de lijst komt hooguit elke 5 minuten uit de database."""
        if time.monotonic() - self._kandidaten_tijd > 300:
            try:
                accounts, historie = await self.bot.repo.rsn_kandidaten()
                self._kandidaten = koppel_service.rsn_kandidaten_uit(accounts, historie)
                self._kandidaten_tijd = time.monotonic()
            except Exception:  # noqa: BLE001 - aanvullen mag nooit een fout tonen
                return []
        return [app_commands.Choice(name=label, value=waarde) for label, waarde in
                koppel_service.rsn_suggesties(self._kandidaten, huidig, alleen_vrij=alleen_vrij)]

    async def _staff_rsn_keuzes(self, interaction: discord.Interaction, huidig: str, *,
                                alleen_vrij: bool) -> list[app_commands.Choice[str]]:
        """Staff-commando's staan voor iedereen in het menu; de ledenlijst krijgt alleen staff te zien."""
        if not await is_staff_lid(self.bot, interaction.user):
            return []
        return await self._rsn_keuzes(huidig, alleen_vrij=alleen_vrij)

    def _vergeet_kandidaten(self) -> None:
        self._kandidaten_tijd = 0.0

    async def cog_load(self) -> None:
        # De knop "Koppel je RSN" onder welkomstberichten blijft zo ook na een herstart werken.
        self.bot.add_view(self.koppel_knop())

    def koppel_knop(self) -> KoppelKnop:
        return KoppelKnop(self.koppel_via_knop)

    async def koppel_via_knop(self, gebruiker: discord.abc.User, rsn: str) -> str:
        uitkomst = await self.geef_rsn_op(gebruiker, rsn)
        rank = await self._rank_rol(gebruiker.id) if uitkomst.ok and not uitkomst.wacht else None
        return uitkomst.boodschap + (f"\nJe rank in Discord is **{rank}**." if rank else "")

    async def _rank_rol(self, discord_id: int) -> str | None:
        landing = self.bot.get_cog("Landing")
        return await landing.na_koppelen(str(discord_id)) if landing is not None else None

    async def geef_rsn_op(self, gebruiker: discord.abc.User, rsn: str) -> koppel_service.Uitkomst:
        """RSN die een lid zelf opgeeft: via de knop, het landingsbericht of /koppel."""
        guild = self.bot.guild()
        lid = guild.get_member(gebruiker.id) if guild else None
        naam = (lid or gebruiker).display_name  # in een DM kent Discord de bijnaam uit de server niet
        uitkomst = await koppel_service.koppel_zelf(self.bot.repo, str(gebruiker.id), naam, rsn)
        if uitkomst.wacht:
            await self.bot.repo.log(f"📝 {naam} gaf RSN {rsn} op; koppelt zodra die in de clan komt.")
        elif uitkomst.ok:
            self._vergeet_kandidaten()
            await self.bot.log_staff(f"🔗 {naam} koppelde RSN `{rsn}`.")
        return uitkomst

    async def rank_inhoud(self, gebruiker: discord.abc.User) -> dict:
        """Voor het snelmenu: hetzelfde antwoord als /mijnrank."""
        uitkomst = await koppel_service.rank_overzicht(self.bot.repo, str(gebruiker.id), await self._vandaag())
        return {"content": uitkomst.boodschap}

    async def _vandaag(self):
        inst = await self.bot.instellingen()
        return lokale_datum(datetime.now().astimezone(), inst.timezone)

    @commands.hybrid_command(name="koppel", description="Koppel je RSN aan je Discord")
    @app_commands.describe(rsn="Je in-game naam; begin te typen en kies uit de lijst")
    async def koppel(self, ctx: commands.Context, *, rsn: str) -> None:
        await ctx.defer(ephemeral=True)
        await ctx.send(await self.koppel_via_knop(ctx.author, rsn), ephemeral=True)

    @koppel.autocomplete("rsn")
    async def _koppel_rsn(self, interaction: discord.Interaction, huidig: str):
        # Pas vanaf 3 tekens: zo is /koppel geen lijst om vrije namen uit te kiezen.
        if len(huidig.strip()) < 3:
            return []
        return await self._rsn_keuzes(huidig, alleen_vrij=True)

    @commands.hybrid_command(name="ontkoppel", description="Haal je RSN-koppeling weg")
    async def ontkoppel(self, ctx: commands.Context) -> None:
        await ctx.defer(ephemeral=True)
        # Eerst de rol, dan de koppeling: mislukt het daarna, dan geeft de koppelronde de rol gewoon terug.
        if (landing := self.bot.get_cog("Landing")) and await self.bot.repo.lid_op_discord(str(ctx.author.id)):
            await landing.noteer_ontkoppeld(str(ctx.author.id), await self.bot.instellingen())
        uitkomst = await koppel_service.ontkoppel(self.bot.repo, str(ctx.author.id))
        await ctx.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            self._vergeet_kandidaten()
            await self.bot.log_staff(f"✂️ {ctx.author.display_name} heeft zich ontkoppeld.")

    @commands.hybrid_command(name="mijnrank", aliases=["rank"], description="Je rank en de volgende")
    async def mijnrank(self, ctx: commands.Context) -> None:
        await ctx.defer(ephemeral=True)
        uitkomst = await koppel_service.rank_overzicht(self.bot.repo, str(ctx.author.id),
                                                       await self._vandaag())
        await ctx.send(uitkomst.boodschap, ephemeral=True)

    @commands.hybrid_command(name="rankups", description="Wie krijgt binnenkort een rank-up?")
    @app_commands.describe(dagen="Binnen hoeveel dagen (standaard 30)", rank="Alleen leden met deze rank")
    async def rankups(self, ctx: commands.Context, dagen: commands.Range[int, 1, 3650] = 30,
                      rank: str | None = None) -> None:
        await ctx.defer(ephemeral=True)
        regels = await sync_service.komende_rankups_lijst(self.bot.repo, await self._vandaag(), dagen, rank)
        titel = f"⬆️ Rank-ups binnen {dagen} dagen" + (f" · {rank}" if rank else "")
        await ctx.send(embed=embed(titel, komende_rankups_tekst(regels, max_regels=25)), ephemeral=True)

    @rankups.autocomplete("rank")
    async def _rankups_rank(self, interaction: discord.Interaction, huidig: str):
        return await self._rank_autocomplete(interaction, huidig)

    # ------------------------------------------------------------------ staff
    @commands.hybrid_command(name="koppellid", aliases=["koppel_lid"], description="(Staff) Koppel lid aan RSN")
    @app_commands.describe(lid="Wie in Discord", rsn="Kies uit wie nog geen Discord heeft, of typ zelf een RSN")
    @staff
    async def koppel_lid(self, ctx: commands.Context, lid: discord.Member, rsn: str) -> None:
        await ctx.defer(ephemeral=True)
        uitkomst = await koppel_service.koppel_door_staff(self.bot.repo, str(lid.id), lid.display_name, rsn,
                                                          f"discord:{ctx.author.display_name}")
        await ctx.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            self._vergeet_kandidaten()
            await self.bot.log_staff(f"🔗 {ctx.author.display_name}: {uitkomst.boodschap}")
            if not uitkomst.wacht:
                await self._rank_rol(lid.id)

    @koppel_lid.autocomplete("rsn")
    async def _koppellid_rsn(self, interaction: discord.Interaction, huidig: str):
        return await self._staff_rsn_keuzes(interaction, huidig, alleen_vrij=True)

    @commands.hybrid_command(name="joindatum", aliases=["zet_joindatum"], description="(Staff) Join-datum aanpassen")
    @app_commands.describe(datum="Bijvoorbeeld 2024-11-16")
    @staff
    async def zet_joindatum(self, ctx: commands.Context, rsn: str, datum: str) -> None:
        await ctx.defer(ephemeral=True)
        uitkomst = await koppel_service.zet_joindatum(self.bot.repo, rsn, datum)
        await ctx.send(uitkomst.boodschap, ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"📅 {ctx.author.display_name}: {uitkomst.boodschap}")

    @zet_joindatum.autocomplete("rsn")
    async def _joindatum_rsn(self, interaction: discord.Interaction, huidig: str):
        return await self._staff_rsn_keuzes(interaction, huidig, alleen_vrij=False)

    @commands.hybrid_command(name="zetrank", aliases=["zet_rank"], description="(Staff) Rank handmatig zetten")
    @app_commands.describe(vastzetten="Ja = de bot past deze rank nooit meer automatisch aan")
    @staff
    async def zet_rank(self, ctx: commands.Context, rsn: str, rank: str,
                       vastzetten: bool = False) -> None:
        await ctx.defer(ephemeral=True)
        uitkomst = await koppel_service.zet_rank(self.bot.repo, rsn, rank, vastzetten, str(ctx.author.id),
                                                 await self._vandaag())
        tekst = uitkomst.boodschap
        if uitkomst.ok and (progressie := self.bot.get_cog("Progressie")):
            tekst += "\n" + await progressie.zet_rol_voor_lid(uitkomst.lid, uitkomst.van, await self.bot.instellingen())
        await ctx.send(tekst, ephemeral=True)
        if uitkomst.ok:
            await self.bot.log_staff(f"🎖️ {ctx.author.display_name}: {uitkomst.boodschap}")

    @zet_rank.autocomplete("rsn")
    async def _zetrank_rsn(self, interaction: discord.Interaction, huidig: str):
        return await self._staff_rsn_keuzes(interaction, huidig, alleen_vrij=False)

    @zet_rank.autocomplete("rank")
    async def _rank_autocomplete(self, interaction: discord.Interaction, huidig: str):
        tiers = await self.bot.repo.rank_tiers()
        return [app_commands.Choice(name=t.name, value=t.name)
                for t in tiers if huidig.lower() in t.name.lower()][:25]


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Koppelen(bot))
