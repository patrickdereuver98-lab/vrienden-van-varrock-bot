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
        if lid.bot or (self.bot.guild_id() and lid.guild.id != self.bot.guild_id()):
            return
        try:
            inst = await self.bot.instellingen()
            if inst.aan("welkom"):
                await self._verwelkom(lid, inst)
        except Exception:
            log.exception("Welkomstbericht voor %s mislukt", lid.id)

    async def _dm(self, lid: discord.abc.User, guild: discord.Guild | None, inst: Instellingen,
                  teksten: dict[str, str], waarden: dict[str, str],
                  ) -> tuple[str, discord.Embed | None, discord.ui.View | None, str | None]:
        """Tekst, regels, knop en landingslink. Met een landingsbericht staan de regels en het RSN-veld daar;
        de DM wijst dan alleen de weg."""
        landing = self.bot.get_cog("Landing")
        link = await landing.link(guild) if landing and guild else None
        tekst = await self.bot.gemini.schrijf_welkom(
            vul_in(tekst_of_standaard("welkom_landing" if link else "welkom_dm", teksten), waarden),
            lid.display_name, waarden["server"], ai=inst.aan("ai_teksten"), prompts=teksten)
        if not link:
            return tekst, regels_embed(tekst_of_standaard("clanregels", teksten)), self._koppel_knop(), None
        view = discord.ui.View()
        view.add_item(discord.ui.Button(label="Naar de regels", emoji="📜", url=link))
        return tekst, None, view, link

    async def _verwelkom(self, lid: discord.Member, inst: Instellingen) -> None:
        # Eén welkom per lid per dag: een dubbel join-event of snelle rejoin geeft geen tweede bericht.
        dag = lokale_datum(datetime.now(timezone.utc), inst.timezone).isoformat()
        sleutel = f"welkom:{lid.id}:{dag}"
        if not await self.bot.repo.claim_melding("welkom", sleutel):
            return

        teksten = await self.bot.teksten()
        waarden = {"mention": lid.mention, "naam": lid.display_name, "server": lid.guild.name}
        dm_tekst, regels, knop, link = await self._dm(lid, lid.guild, inst, teksten, waarden)

        if inst.test_mode:
            # Testmodus: geen DM naar echte leden, wel een voorbeeld in het testkanaal.
            bericht = await self.bot.stuur("welkom", f"Voorbeeld welkomst-DM voor {lid.display_name}:\n\n{dm_tekst}",
                                           embed=regels, instellingen=inst, view=knop)
            route = "testkanaal"
        else:
            try:
                bericht = await lid.send(dm_tekst, embed=regels, view=knop)
                route = "DM"
            except discord.HTTPException:
                if link:  # het lid ziet het landingskanaal toch al: geen extra bericht (les 19)
                    await self.bot.repo.log(f"👋 {lid.display_name} is binnen. Een DM lukte niet, "
                                            "het landingskanaal staat klaar.", actie="dm.mislukt")
                    return
                # DM's dicht (Forbidden) of een andere fout: dan in het welkomstkanaal.
                await self.bot.repo.log(f"👋 Geen welkomst-DM naar {lid.display_name}.", actie="dm.mislukt")
                kanaal_tekst = vul_in(tekst_of_standaard("welkom_kanaal", teksten), waarden)
                bericht = await self.bot.stuur("welkom", kanaal_tekst, instellingen=inst, view=self._koppel_knop())
                route = "welkomstkanaal"

        if bericht is None:
            await self.bot.repo.geef_claim_vrij(sleutel)
            await self.bot.log_staff(f"⚠️ Welkomstbericht voor {lid.display_name} niet verstuurd: geen DM "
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
            dm_tekst, regels, knop, _ = await self._dm(lid, ctx.guild, inst, teksten, waarden)
            await lid.send(dm_tekst, embed=regels, view=knop)
            antwoord = "Verstuurd, kijk in je DM's."
        except discord.HTTPException:
            antwoord = "Ik kan je geen DM sturen. Staan je DM's voor deze server uit?"
        await ctx.send(antwoord, ephemeral=True)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Welkom(bot))
