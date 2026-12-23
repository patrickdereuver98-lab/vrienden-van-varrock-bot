"""Landingsbericht: een nieuw lid accepteert de regels, vult verplicht zijn RSN in en krijgt dan pas zijn rol.

De bot past nooit zelf kanaalrechten aan: welke kanalen achter de akkoord-rol zitten, regelt staff in Discord.
Tickets blijven bij Ticket Tool; de tweede knop is een link naar dat kanaal.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time

import discord
from discord.ext import commands

from src.bot.commando import beheer, staffdrempel
from src.bot.knoppen import LandingKnoppen
from src.bot.vvv_bot import VvvBot, embed
from src.services.instellingen import Instellingen
from src.services.landing import STAFFRECHTEN, RolInfo, controle_tekst, rol_probleem
from src.services.teksten import MAX_LENGTE_EMBED, tekst_of_standaard

log = logging.getLogger(__name__)

VRIENDEN = "landing_vrienden"  # bot_settings: wie via de landing kwam en nog niet in de clan zit
BERICHT = "landing_bericht"  # bot_settings: {"kanaal": id, "bericht": id}


def kanaal_link(guild_id: int, kanaal_id: int | str) -> str:
    return f"https://discord.com/channels/{guild_id}/{kanaal_id}"


class Landing(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self._slot = asyncio.Lock()  # VRIENDEN lezen en schrijven gebeurt nooit tegelijk
        self._gewaarschuwd: dict[str, float] = {}
        self._plek: dict | None = None  # onthouden, zodat niet elk verwijderd bericht de database raakt
        self._plek_bekend = False

    async def cog_load(self) -> None:
        self.bot.add_view(LandingKnoppen(self.accepteer))  # blijft werken na een herstart

    # ------------------------------------------------------------------ rollen
    async def _waarschuw(self, soort: str, tekst: str, inst: Instellingen) -> None:
        """Hooguit één melding per kwartier per soort: iedereen kan op de knop blijven klikken."""
        if time.monotonic() - self._gewaarschuwd.get(soort, float("-inf")) > 900:
            self._gewaarschuwd[soort] = time.monotonic()
            await self.bot.log_staff(f"⚠️ {tekst}", inst, niveau="waarschuwing")

    @staticmethod
    def _rol(guild: discord.Guild, rol_id: int | None, wat: str,
             inst: Instellingen) -> tuple[discord.Role | None, str | None]:
        rol = guild.get_role(rol_id) if rol_id else None
        info = None
        if rol is not None and not rol.is_default():
            bingo = guild.get_role(inst.bingo_staff_vanaf_rol) if inst.bingo_staff_vanaf_rol else None
            drempels = [d for d in (staffdrempel(guild, inst), bingo) if d is not None and not d.is_default()]
            info = RolInfo(rol.name, rol < guild.me.top_role,
                           [r for r in STAFFRECHTEN if getattr(rol.permissions, r)], rol.managed,
                           staff=rol.id == inst.staff_role_id or any(rol >= d for d in drempels))
        fout = rol_probleem(info, wat)
        return (None if fout else rol), fout

    def _vriendenrol(self, guild: discord.Guild, inst: Instellingen) -> tuple[discord.Role | None, str | None]:
        if inst.rol_vrienden and inst.rol_vrienden == inst.rol_akkoord:
            return None, "De rol voor vrienden is dezelfde als de rol na accepteren. Kies twee verschillende rollen."
        return self._rol(guild, inst.rol_vrienden, "vrienden van de clan", inst)

    async def accepteer(self, lid: discord.abc.User, rsn: str) -> str:
        """Achter het formulier. Pas met een geldige RSN komt de rol; de tekst is het antwoord aan het lid."""
        koppelen = self.bot.get_cog("Koppelen")
        if not isinstance(lid, discord.Member) or koppelen is None:
            return "Dat lukte even niet. Probeer het zo opnieuw."
        inst = await self.bot.instellingen()
        akkoord, fout = self._rol(lid.guild, inst.rol_akkoord, "wie de regels accepteert", inst)
        if akkoord is None:
            await self._waarschuw("akkoord", f"{lid.display_name} kan de regels niet accepteren. {fout}", inst)
            return "Ik kan je nog geen toegang geven. Staff heeft een melding gekregen en kijkt ernaar."

        bestaand = await self.bot.repo.lid_op_discord(str(lid.id))
        if bestaand:
            in_clan = bestaand.get("status") != "verlaten"
            naam = next((a["rsn"] for a in bestaand.get("member_accounts") or []), "je RSN")
            boodschap = f"Je was al gekoppeld aan **{naam}**."
        else:
            uitkomst = await koppelen.geef_rsn_op(lid, rsn)
            if not uitkomst.ok:
                return f"{uitkomst.boodschap}\nJe hebt nog geen toegang. Kom je er niet uit, maak dan een ticket aan."
            in_clan, boodschap = not uitkomst.wacht, uitkomst.boodschap

        if inst.test_mode:
            return f"{boodschap}\n🧪 Testmodus: ik geef nu geen rollen."
        vrienden, vrienden_fout = self._vriendenrol(lid.guild, inst)
        rollen = [akkoord] + ([vrienden] if vrienden and not in_clan else [])
        try:
            await lid.add_roles(*rollen, reason="Regels geaccepteerd en RSN opgegeven")
        except discord.HTTPException as f:
            await self._waarschuw("rol", f"Rol geven aan {lid.display_name} mislukt na het accepteren: {f}", inst)
            return f"{boodschap}\nJe rol geven lukte niet. Klik zo nog eens op de knop, of maak een ticket aan."
        if not in_clan and inst.rol_vrienden and vrienden_fout:
            await self._waarschuw("vrienden", f"{lid.display_name} kreeg de vriendenrol niet. {vrienden_fout}", inst)
        if in_clan:
            clanlid = bestaand or await self.bot.repo.lid_op_discord(str(lid.id)) or {}
            try:
                if rank := await self._geef_rank(lid, clanlid.get("current_rank"), inst):
                    boodschap += f"\nJe rank in Discord is **{rank}**."
            except discord.HTTPException as f:
                await self._waarschuw("rol", f"Rank-rol geven aan {lid.display_name} mislukt: {f}", inst)
        else:
            await self._noteer_vriend(lid.id)
        await self.bot.repo.log(f"📜 {lid.display_name} accepteerde de regels "
                                f"({'clanlid' if in_clan else 'nog niet in de clan'}).")
        return f"{boodschap}\n✅ Regels geaccepteerd. Je ziet nu de rest van de server, veel plezier!"

    async def _noteer_vriend(self, discord_id: int) -> None:
        async with self._slot:
            nu = await self.bot.repo.instelling(VRIENDEN) or []
            if str(discord_id) not in nu:
                await self.bot.repo.zet_instelling(VRIENDEN, [*nu, str(discord_id)])

    async def _geef_rank(self, lid: discord.Member, rank: str | None, inst: Instellingen) -> str | None:
        """De rank-rol voor een clanlid dat er nog geen heeft (nieuw = Protector). Geeft de naam van de rol terug.

        Alleen ranks op diensttijd: de RSN is zelf opgegeven, dus een hogere rank zoals Captain geeft staff."""
        tiers = sorted(await self.bot.repo.rank_tiers(), key=lambda t: t.sort_order)
        auto = [t for t in tiers if t.is_auto]
        tier = next((t for t in tiers if t.name == rank), None) or (auto[0] if auto else None)
        heeft = {str(r.id) for r in lid.roles}
        if tier is None or tier.discord_role_id in heeft or any(t.discord_role_id in heeft for t in auto):
            return None
        if not tier.is_auto:
            await self._waarschuw(f"rank:{lid.id}", f"{lid.display_name} is in-game {tier.name}. Die rol geef ik niet "
                                                    "vanzelf; geef hem zelf als het klopt.", inst)
            return None
        rol, fout = self._rol(lid.guild, int(tier.discord_role_id) if tier.discord_role_id else None,
                              f"rank {tier.name}", inst)
        if rol is None:
            await self._waarschuw("rank", f"{lid.display_name} kreeg geen rank-rol. {fout}", inst)
            return None
        await lid.add_roles(rol, reason="Regels geaccepteerd en RSN zit in de clan")
        return rol.name

    async def ruim_vrienden_op(self, clanleden: dict[str, str | None], inst: Instellingen) -> None:
        """Wie via de landing "vriend" werd en nu gekoppeld in de clan zit: rank-rol erbij, vriendenrol eraf.

        `clanleden`: Discord-ID → rank. Alleen wie zelf via de landing binnenkwam; andere leden raakt de bot niet
        aan. Draait elke koppelronde (5 minuten), dus een mislukte poging komt vanzelf terug."""
        guild = self.bot.guild()
        if guild is None or inst.test_mode:
            return
        async with self._slot:
            nu = await self.bot.repo.instelling(VRIENDEN) or []
            blijft = []
            for discord_id in nu:
                lid = guild.get_member(int(discord_id))
                if lid is None:
                    continue  # weg uit de server, en daarmee ook de rol
                if discord_id not in clanleden or not await self._word_clanlid(lid, clanleden[discord_id], inst):
                    blijft.append(discord_id)
            if blijft != nu:
                await self.bot.repo.zet_instelling(VRIENDEN, blijft)

    async def _word_clanlid(self, lid: discord.Member, rank: str | None, inst: Instellingen) -> bool:
        try:
            await self._geef_rank(lid, rank, inst)
            vrienden, _ = self._vriendenrol(lid.guild, inst)
            if vrienden is not None and vrienden in lid.roles:
                await lid.remove_roles(vrienden, reason="Zit nu in de clan")
            return True
        except discord.HTTPException:
            log.warning("Rollen bijwerken voor nieuw clanlid %s mislukt", lid.id, exc_info=True)
            return False

    # ------------------------------------------------------------------ welkomst-DM
    async def link(self, guild: discord.Guild) -> str | None:
        """Link naar het landingskanaal; None zolang er geen landingsbericht staat."""
        plek = await self.bot.repo.instelling(BERICHT)
        kanaal = guild.get_channel(int(plek["kanaal"])) if isinstance(plek, dict) and plek.get("kanaal") else None
        return kanaal_link(guild.id, kanaal.id) if kanaal else None

    # ------------------------------------------------------------------ command
    def _controle(self, guild: discord.Guild, hier: discord.abc.GuildChannel, inst: Instellingen) -> str:
        """Alleen kijken, niets aanpassen."""
        iedereen = guild.default_role
        akkoord, fout = self._rol(guild, inst.rol_akkoord, "wie de regels accepteert", inst)
        problemen = [fout] if fout else []
        _, fout = self._vriendenrol(guild, inst)
        problemen += [fout] if fout else []
        if not guild.me.guild_permissions.manage_roles:
            problemen.append("Ik mis het recht Rollen beheren.")
        if not hier.permissions_for(iedereen).view_channel:
            problemen.append("Nieuwe leden kunnen dit kanaal niet zien.")
        ticket = guild.get_channel(inst.ticket_kanaal) if inst.ticket_kanaal else None
        if ticket is None:
            problemen.append("Er is geen ticketkanaal gekozen, dus de ticketknop ontbreekt.")
        elif not ticket.permissions_for(iedereen).view_channel:
            problemen.append(f"Nieuwe leden kunnen #{ticket.name} niet zien, dus de ticketknop werkt voor hen niet.")
        alle = [k for k in guild.channels if not isinstance(k, discord.CategoryChannel)]
        zichtbaar = [k for k in alle if k.permissions_for(guild.me).view_channel]
        open_kanalen = [k.name for k in zichtbaar
                        if k.permissions_for(iedereen).view_channel and k.id not in (hier.id, inst.ticket_kanaal)]
        zonder = sum(1 for m in guild.members if not m.bot and akkoord not in m.roles) if akkoord else 0
        return controle_tekst(problemen, open_kanalen, len(alle) - len(zichtbaar), zonder)

    @staticmethod
    async def _oude_weg(guild: discord.Guild, plek: object) -> None:
        """Er staat er één: verhuist het bericht, dan gaat dat van de bot in het vorige kanaal weg."""
        kanaal = guild.get_channel(int(plek["kanaal"])) if isinstance(plek, dict) and plek.get("kanaal") else None
        if isinstance(kanaal, discord.TextChannel):
            with contextlib.suppress(discord.HTTPException):
                await kanaal.get_partial_message(int(plek["bericht"])).delete()

    @commands.Cog.listener()
    async def on_raw_message_delete(self, weg: discord.RawMessageDeleteEvent) -> None:
        """Haalt staff het bericht weg, dan werkt de welkomst-DM weer zoals zonder landing."""
        guild = self.bot.guild()
        if guild is None or weg.guild_id != guild.id or (weg.cached_message and weg.cached_message.author != guild.me):
            return
        plek = self._plek if self._plek_bekend else await self.bot.repo.instelling(BERICHT)
        self._plek, self._plek_bekend = plek, True
        if isinstance(plek, dict) and plek.get("bericht") == str(weg.message_id):
            await self.bot.repo.zet_instelling(BERICHT, {})
            self._plek = None

    @commands.hybrid_command(name="landing", description="(Beheer) Zet hier het bericht met regels, RSN en ticket")
    @beheer
    async def landing(self, ctx: commands.Context) -> None:
        """Plaatst het landingsbericht, of werkt het bij als het al in dit kanaal staat."""
        await ctx.defer(ephemeral=True)
        inst = await self.bot.instellingen()
        if ctx.interaction is None:  # anders ziet iedereen in het landingskanaal de controle
            await ctx.send("Gebruik hiervoor het slash-commando `/landing`.")
            return
        if ctx.guild is None or ctx.guild != self.bot.guild() or not isinstance(ctx.channel, discord.TextChannel):
            await ctx.send("Gebruik dit in een tekstkanaal van de server waarin ik werk.", ephemeral=True)
            return
        teksten = await self.bot.teksten()
        inhoud = {
            "content": tekst_of_standaard("landing", teksten)[:2000],
            "embed": embed("📜 Clanregels", tekst_of_standaard("clanregels", teksten)[:MAX_LENGTE_EMBED]),
            "view": LandingKnoppen(self.accepteer, kanaal_link(ctx.guild.id, inst.ticket_kanaal)
                                   if inst.ticket_kanaal and ctx.guild.get_channel(inst.ticket_kanaal) else None),
            "allowed_mentions": discord.AllowedMentions.none(),
        }
        plek = await self.bot.repo.instelling(BERICHT)
        try:
            bericht = None
            if isinstance(plek, dict) and str(plek.get("kanaal")) == str(ctx.channel.id):
                try:
                    bericht = await ctx.channel.get_partial_message(int(plek["bericht"])).edit(**inhoud)
                except discord.NotFound:
                    bericht = None
            gedaan = "bijgewerkt" if bericht else "geplaatst"
            if bericht is None:
                bericht = await ctx.channel.send(**inhoud)
                await self._oude_weg(ctx.guild, plek)
        except discord.HTTPException:
            log.warning("Landingsbericht plaatsen mislukt", exc_info=True)
            await ctx.send("Dat lukte niet. Mag ik in dit kanaal schrijven en links insluiten?", ephemeral=True)
            return
        self._plek, self._plek_bekend = {"kanaal": str(ctx.channel.id), "bericht": str(bericht.id)}, True
        await self.bot.repo.zet_instelling(BERICHT, self._plek)
        await self.bot.repo.log(f"📜 {ctx.author.display_name} heeft het landingsbericht {gedaan} "
                                f"in #{ctx.channel.name}.")
        controle = self._controle(ctx.guild, ctx.channel, inst)
        await ctx.send(f"Het landingsbericht is {gedaan}.\n\n{controle}"[:2000], ephemeral=True)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Landing(bot))
