"""Welkomstbericht per DM voor nieuwe leden, met fallback naar een kanaal, en /regels.

Teksten komen uit `bot_texts` (bewerkbaar via het dashboard), met de
ingebouwde standaardtekst als terugval.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

import discord
from discord.ext import commands

from src.bot.commando import staff
from src.bot.vvv_bot import VvvBot, embed
from src.services.event_engine import lokale_datum
from src.services.instellingen import Instellingen
from src.services.teksten import MAX_LENGTE_EMBED, tekst_of_standaard, vul_in

log = logging.getLogger(__name__)


def regels_embed(regels: str) -> discord.Embed:
    return embed("📜 Clanregels", regels[:MAX_LENGTE_EMBED])


class Welkom(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot

    def _koppel_knop(self) -> discord.ui.View | None:
        """Knop "Koppel je RSN" onder het welkomstbericht (als de koppel-module geladen is)."""
        koppelen = self.bot.get_cog("Koppelen")
        return koppelen.koppel_knop() if koppelen is not None else None

    async def regels_inhoud(self, _gebruiker: discord.abc.User | None = None) -> dict:
        teksten = await self.bot.teksten()
        return {"embed": regels_embed(tekst_of_standaard("clanregels", teksten))}

    # ------------------------------------------------------------------ nieuw lid
    @commands.Cog.listener()
    async def on_member_join(self, lid: discord.Member) -> None:
        if lid.bot or (self.bot.config.discord_guild_id and lid.guild.id != self.bot.config.discord_guild_id):
            return
        try:
            inst = await self.bot.instellingen()
            if inst.aan("welkom"):
                await self._verwelkom(lid, inst)
        except Exception:
            log.exception("Welkomstbericht voor %s mislukt", lid.id)

    async def _verwelkom(self, lid: discord.Member, inst: Instellingen) -> None:
        # Eén welkom per lid per dag: een dubbel join-event of snelle rejoin geeft geen tweede bericht.
        dag = lokale_datum(datetime.now(timezone.utc), inst.timezone).isoformat()
        sleutel = f"welkom:{lid.id}:{dag}"
        if not await self.bot.repo.claim_melding("welkom", sleutel):
            return

        teksten = await self.bot.teksten()
        waarden = {"mention": lid.mention, "naam": lid.display_name, "server": lid.guild.name}
        dm_tekst = await self.bot.gemini.schrijf_welkom(
            vul_in(tekst_of_standaard("welkom_dm", teksten), waarden), lid.display_name, lid.guild.name,
            ai=inst.aan("ai_teksten"), prompts=teksten)
        regels = regels_embed(tekst_of_standaard("clanregels", teksten))

        if inst.test_mode:
            # Testmodus: geen DM naar echte leden, wel een voorbeeld in het testkanaal.
            bericht = await self.bot.stuur("welkom", f"Voorbeeld welkomst-DM voor {lid.display_name}:\n\n{dm_tekst}",
                                           embed=regels, instellingen=inst, view=self._koppel_knop())
            route = "testkanaal"
        else:
            try:
                bericht = await lid.send(dm_tekst, embed=regels, view=self._koppel_knop())
                route = "DM"
            except discord.HTTPException:
                # DM's dicht (Forbidden) of een andere fout: dan in het welkomstkanaal.
                kanaal_tekst = vul_in(tekst_of_standaard("welkom_kanaal", teksten), waarden)
                bericht = await self.bot.stuur("welkom", kanaal_tekst, instellingen=inst, view=self._koppel_knop())
                route = "welkomstkanaal"

        if bericht is None:
            await self.bot.repo.geef_claim_vrij(sleutel)
            await self.bot.log_staff(f"⚠️ Welkomstbericht voor {lid.mention} niet verstuurd: geen DM "
                                     "mogelijk en geen welkomstkanaal ingesteld.", inst, niveau="waarschuwing")
            return
        await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)
        await self.bot.repo.log(f"👋 Welkom verstuurd naar {lid.display_name} via {route}.")

    # ------------------------------------------------------------------ commands
    @commands.hybrid_command(name="regels", description="De clanregels")
    async def regels(self, ctx: commands.Context) -> None:
        await ctx.send(**await self.regels_inhoud(), ephemeral=True)

    @commands.hybrid_command(name="welkomtest", aliases=["welkom_test"], description="(Staff) Welkom-DM naar jezelf")
    @staff
    async def welkom_test(self, ctx: commands.Context) -> None:
        teksten = await self.bot.teksten()
        inst = await self.bot.instellingen()
        lid = ctx.author
        waarden = {"mention": lid.mention, "naam": lid.display_name,
                   "server": ctx.guild.name if ctx.guild else "de server"}
        try:
            dm_tekst = await self.bot.gemini.schrijf_welkom(
                vul_in(tekst_of_standaard("welkom_dm", teksten), waarden), lid.display_name, waarden["server"],
                ai=inst.aan("ai_teksten"), prompts=teksten)
            await lid.send(dm_tekst, embed=regels_embed(tekst_of_standaard("clanregels", teksten)),
                           view=self._koppel_knop())
            antwoord = "Verstuurd, kijk in je DM's."
        except discord.HTTPException:
            antwoord = "Ik kan je geen DM sturen. Staan je DM's voor deze server uit?"
        await ctx.send(antwoord, ephemeral=True)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Welkom(bot))
