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

from src.bot.commando import beheer
from src.bot.knoppen import LandingKnoppen
from src.bot.rollen import uitdeelbare_rol
from src.bot.vvv_bot import VvvBot, embed
from src.services.instellingen import Instellingen
from src.services.landing import controle_tekst
from src.services.rank_engine import STAFFRANKS, RankTier
from src.services.teksten import MAX_LENGTE_EMBED, tekst_of_standaard

log = logging.getLogger(__name__)

VRIENDEN = "landing_vrienden"  # bot_settings: wie via de landing kwam en nog niet in de clan zit
VERTROKKEN = "landing_vertrokken"  # bot_settings: uit de clan, rank-rol moet er nog af
ONTKOPPELD = "landing_ontkoppeld"  # bot_settings: RSN losgekoppeld, rank-rol moet er nog af
OUD_LEDEN = "landing_oud_leden"  # bot_settings: had al een rank; bij terugkeer ook achievement-ranks
LEDENCHECK_PAUZE = 600  # seconden tussen twee extra ledenchecks na een nieuwe aanmelding
DAG = 24 * 3600
BERICHT = "landing_bericht"  # bot_settings: {"kanaal": id, "bericht": id}


def kanaal_link(guild_id: int, kanaal_id: int | str) -> str:
    return f"https://discord.com/channels/{guild_id}/{kanaal_id}"


class Landing(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self._slot = asyncio.Lock()  # VRIENDEN en VERTROKKEN lezen en schrijven gebeurt nooit tegelijk
        self._gewaarschuwd: dict[str, float] = {}
        self._plek: dict | None = None  # onthouden, zodat niet elk verwijderd bericht de database raakt
        self._plek_bekend = False
        self._ledencheck_op = float("-inf")
        self._taken: set[asyncio.Task] = set()  # anders ruimt Python een lopende taak op

    async def cog_load(self) -> None:
        self.bot.add_view(LandingKnoppen(self.accepteer))  # blijft werken na een herstart

    # ------------------------------------------------------------------ rollen
    async def _waarschuw(self, soort: str, tekst: str, inst: Instellingen, pauze: float = 900) -> None:
        """Hooguit één melding per kwartier per soort: iedereen kan op de knop blijven klikken."""
        if time.monotonic() - self._gewaarschuwd.get(soort, float("-inf")) > pauze:
            self._gewaarschuwd[soort] = time.monotonic()
            await self.bot.log_staff(f"⚠️ {tekst}", inst, niveau="waarschuwing")

    _rol = staticmethod(uitdeelbare_rol)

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
                rank, gelukt = await self._geef_rank(lid, clanlid.get("current_rank"), inst)
                if rank:
                    boodschap += f"\nJe rank in Discord is **{rank}**."
            except discord.HTTPException as f:
                gelukt = False
                await self._waarschuw("rol", f"Rank-rol geven aan {lid.display_name} mislukt: {f}", inst)
            if not gelukt:
                await self._noteer(lid.id)  # de koppelronde probeert het opnieuw
        else:
            await self._noteer(lid.id)
            self._zoek_in_clan(inst)
        await self.bot.repo.log(f"📜 {lid.display_name} accepteerde de regels "
                                f"({'clanlid' if in_clan else 'nog niet in de clan'}).")
        return f"{boodschap}\n✅ Regels geaccepteerd. Je ziet nu de rest van de server, veel plezier!"

    def _zoek_in_clan(self, inst: Instellingen) -> None:
        """Net in de clan? De ledenlijst komt elk uur; na een aanmelding kijkt de bot meteen, op de achtergrond.

        Hooguit eens per 10 minuten (één WOM-verzoek). De koppelronde geeft daarna de rank-rol."""
        progressie = self.bot.get_cog("Progressie")
        if (progressie is None or self.bot.wom.pauze_resterend
                or time.monotonic() - self._ledencheck_op < LEDENCHECK_PAUZE):
            return
        self._ledencheck_op = time.monotonic()
        taak = asyncio.create_task(progressie.ledencheck(inst))
        self._taken.add(taak)
        taak.add_done_callback(self._taken.discard)

    async def _noteer(self, discord_id: int) -> None:
        """Op de lijst voor de koppelronde: nog niet in de clan, of de rank-rol lukte nog niet."""
        async with self._slot:
            nu = await self.bot.repo.instelling(VRIENDEN) or []
            if str(discord_id) not in nu:
                await self.bot.repo.zet_instelling(VRIENDEN, [*nu, str(discord_id)])

    async def _geef_rank(self, lid: discord.Member, rank: str | None, inst: Instellingen, oud_lid: bool = False
                         ) -> tuple[str | None, bool]:
        """De rank-rol voor een clanlid dat er nog geen heeft (nieuw = Protector).

        Geeft (naam van de gegeven rol, klaar) terug. Niet klaar = de rol ontbreekt of staat verkeerd ingesteld.

        Alleen ranks op diensttijd, want de RSN is zelf opgegeven. Een `oud_lid` (kwam terug) krijgt ook een
        achievement-rank. Een staffrank nooit."""
        tiers = sorted(await self.bot.repo.rank_tiers(), key=lambda t: t.sort_order)
        auto = [t for t in tiers if t.is_auto]
        tier = next((t for t in tiers if t.name == rank), None) or (auto[0] if auto else None)
        heeft = {str(r.id) for r in lid.roles}
        if tier is None or tier.discord_role_id in heeft or any(t.discord_role_id in heeft for t in auto):
            return None, True
        staf = tier.name in STAFFRANKS or any(t.discord_role_id and t.discord_role_id == tier.discord_role_id
                                              for t in tiers if t.name in STAFFRANKS)
        if staf or not tier.is_auto and not oud_lid:
            await self._waarschuw(f"rank:{lid.id}", f"{lid.display_name} is in-game {tier.name}. Die rol geef ik niet "
                                                    "vanzelf; geef hem zelf als het klopt.", inst, pauze=DAG)
            return None, True
        if not tier.is_auto and not tier.discord_role_id:
            return None, True  # achievement-rank zonder Discord-rol (bijv. Nurse)
        rol, fout = self._rol(lid.guild, int(tier.discord_role_id) if tier.discord_role_id else None,
                              f"rank {tier.name}", inst)
        if rol is None:
            await self._waarschuw("rank", f"{lid.display_name} kreeg geen rank-rol. {fout}", inst, pauze=DAG)
            return None, False
        await lid.add_roles(rol, reason="Regels geaccepteerd en RSN zit in de clan")
        return rol.name, True

    async def na_koppelen(self, discord_id: str) -> str | None:
        """Net gekoppeld buiten de landing om (/koppel, /koppellid, ✅ of het dashboard): ook de rank-rol.

        Alleen voor wie de regels al accepteerde: anders is koppelen een omweg langs de landing.
        Een extraatje na het koppelen: een fout hier maakt de koppeling niet ongedaan."""
        try:
            return await self._na_koppelen(discord_id)
        except Exception:
            log.exception("Rank-rol na koppelen mislukt voor %s", discord_id)
            return None

    async def _na_koppelen(self, discord_id: str) -> str | None:
        inst = await self.bot.instellingen()
        guild = self.bot.guild()
        lid = guild.get_member(int(discord_id)) if guild else None
        if lid is None or inst.test_mode or not inst.rol_akkoord \
                or not any(r.id == inst.rol_akkoord for r in lid.roles):
            return None
        clanlid = await self.bot.repo.lid_op_discord(discord_id)
        if clanlid is None or clanlid.get("status") == "verlaten":
            return None
        try:
            rank, gelukt = await self._geef_rank(lid, clanlid.get("current_rank"), inst)
        except discord.HTTPException as fout:
            rank, gelukt = None, False
            await self._waarschuw("rol", f"Rank-rol geven aan {lid.display_name} mislukt: {fout}", inst)
        if not gelukt:
            await self._noteer(lid.id)
        return rank

    async def noteer_vertrek(self, member_ids: list[str]) -> None:
        """Gaat uit de clan (WOM): op de lijst, nog vóór de sync de status aanpast. Ook in testmodus noteren."""
        weg: list[str] = []
        for member_id in member_ids:
            clanlid = await self.bot.repo.lid(member_id)
            if clanlid and clanlid.get("discord_id"):
                weg.append(str(clanlid["discord_id"]))
        if weg:
            async with self._slot:
                await self._voeg_toe(VERTROKKEN, weg)

    async def noteer_ontkoppeld(self, discord_id: str, inst: Instellingen) -> None:
        """Vlak vóór het ontkoppelen: de rank-rol hoort bij die RSN en gaat er meteen af.

        Ook geen oud-lid meer: anders gaf een andere, zelf opgegeven RSN straks een achievement-rank."""
        async with self._slot:
            await self._voeg_toe(ONTKOPPELD, [discord_id])
            oud = await self.bot.repo.instelling(OUD_LEDEN) or []
            if discord_id in oud:
                await self.bot.repo.zet_instelling(OUD_LEDEN, [i for i in oud if i != discord_id])
        await self.ruim_ontkoppeld_op(inst)

    async def ruim_ontkoppeld_op(self, inst: Instellingen) -> None:
        """Rank-rol eraf, ook als diegene al een andere RSN koppelde: `ruim_vrienden_op` geeft dan de juiste."""
        guild = self.bot.guild()
        if guild is None or not guild.chunked or inst.test_mode:
            return
        async with self._slot:
            nu = await self.bot.repo.instelling(ONTKOPPELD) or []
            if not nu:
                return
            tiers = await self.bot.repo.rank_tiers()
            staf = {t.discord_role_id for t in tiers if t.discord_role_id and t.name in STAFFRANKS}
            gewoon = [t for t in tiers if t.discord_role_id not in staf]
            blijft = []
            for discord_id in nu:
                lid = guild.get_member(int(discord_id))
                if lid is None:
                    continue
                if houdt := [r.name for r in lid.roles if str(r.id) in staf]:
                    await self._waarschuw(f"staf:{lid.id}", f"{lid.display_name} is niet meer gekoppeld aan een RSN, "
                                          f"maar heeft nog {', '.join(houdt)}. Klopt dat niet, haal die rol dan zelf "
                                          "weg.", inst)
                if not any(str(r.id) == t.discord_role_id for r in lid.roles for t in gewoon):
                    continue  # had geen rank-rol, dus krijgt hier ook niets
                if await self._word_vriend(lid, gewoon, inst, "niet meer gekoppeld aan een RSN"):
                    await self._voeg_toe(VRIENDEN, [discord_id])
                else:
                    blijft.append(discord_id)
            if blijft != nu:
                await self.bot.repo.zet_instelling(ONTKOPPELD, blijft)

    async def _voeg_toe(self, lijst: str, ids: list[str]) -> None:
        nu = await self.bot.repo.instelling(lijst) or []
        nieuw = list(dict.fromkeys([*nu, *ids]))
        if nieuw != nu:
            await self.bot.repo.zet_instelling(lijst, nieuw)

    async def ruim_vertrokken_op(self, inst: Instellingen, tijdens_sync: bool = False) -> None:
        """Vertrokken leden: rank-rol eraf, Vrienden erbij. Mislukt het, dan probeert de koppelronde het opnieuw."""
        guild = self.bot.guild()
        # Zonder volledige ledenlijst lijkt iedereen weg uit de server.
        if guild is None or not guild.chunked or inst.test_mode:
            return
        progressie = self.bot.get_cog("Progressie")
        if not tijdens_sync and progressie is not None and progressie.sync_bezig():
            return  # de lijst is al geschreven, de status misschien nog niet
        async with self._slot:
            nu = await self.bot.repo.instelling(VERTROKKEN) or []
            if not nu:
                return
            tiers = await self.bot.repo.rank_tiers()
            blijft, wacht_op_terugkeer = [], []
            for discord_id in nu:
                lid = guild.get_member(int(discord_id))
                if lid is None:
                    continue  # weg uit de server
                clanlid = await self.bot.repo.lid_op_discord(discord_id)
                if clanlid and clanlid.get("status") != "verlaten":
                    wacht_op_terugkeer.append(discord_id)  # al weer terug: rollen rechtzetten
                    continue
                if await self._word_vriend(lid, tiers, inst):
                    wacht_op_terugkeer.append(discord_id)  # komt diegene terug, dan volgt de rank-rol vanzelf
                else:
                    blijft.append(discord_id)
            # Ook wie nog mislukte staat op de oud-ledenlijst: de rank-rol kan er al af zijn.
            await self._voeg_toe(OUD_LEDEN, [*wacht_op_terugkeer, *blijft])
            await self._voeg_toe(VRIENDEN, wacht_op_terugkeer)
            if blijft != nu:
                await self.bot.repo.zet_instelling(VERTROKKEN, blijft)

    async def _word_vriend(self, lid: discord.Member, tiers: list[RankTier], inst: Instellingen,
                           wat: str = "uit de clan") -> bool:
        ids = {int(t.discord_role_id) for t in tiers if t.discord_role_id} - {inst.rol_akkoord, inst.rol_vrienden}
        rank_rollen = [r for r in lid.roles if r.id in ids]
        reden = wat[0].upper() + wat[1:]
        eraf = [r for r in rank_rollen if r < lid.guild.me.top_role]
        vrienden, fout = self._vriendenrol(lid.guild, inst)
        try:
            if vrienden is not None and vrienden not in lid.roles:
                await lid.add_roles(vrienden, reason=reden)
            if eraf:
                await lid.remove_roles(*eraf, reason=reden)
        except discord.HTTPException as f:
            await self._waarschuw(f"vertrek:{lid.id}", f"Rollen aanpassen voor {lid.display_name} ({wat}) "
                                                       f"mislukt: {f}", inst, pauze=DAG)
            return False
        if inst.rol_vrienden and fout:
            await self._waarschuw("vrienden", f"{lid.display_name} kreeg de vriendenrol niet. {fout}", inst, pauze=DAG)
        te_hoog = [r.name for r in rank_rollen if r not in eraf]
        if te_hoog:
            await self._waarschuw(f"vertrek:{lid.id}", f"{lid.display_name} is {wat}, maar {', '.join(te_hoog)} "
                                                       "staat boven mijn rol. Haal die zelf weg.", inst)
        if eraf:
            await self.bot.repo.log(f"👋 {lid.display_name} is {wat}: {', '.join(r.name for r in eraf)} eraf.")
        return not (inst.rol_vrienden and fout)  # zonder Vrienden-rol later opnieuw

    async def ruim_vrienden_op(self, clanleden: dict[str, str | None], inst: Instellingen) -> None:
        """Wie "vriend" werd (via de landing of na vertrek) en nu in de clan zit: rank-rol erbij, vriendenrol eraf.

        `clanleden`: Discord-ID → rank. Alleen wie op die lijst staat; andere leden raakt de bot niet aan.
        Draait elke koppelronde (5 minuten), dus een mislukte poging komt vanzelf terug."""
        guild = self.bot.guild()
        if guild is None or inst.test_mode:
            return
        async with self._slot:
            nu = await self.bot.repo.instelling(VRIENDEN) or []
            oud = set(await self.bot.repo.instelling(OUD_LEDEN) or [])
            blijft = []
            for discord_id in nu:
                lid = guild.get_member(int(discord_id))
                if lid is None:
                    continue  # weg uit de server, en daarmee ook de rol
                if discord_id not in clanleden:
                    blijft.append(discord_id)
                    continue
                # Vers lezen: de sync kan het lid net op vertrokken hebben gezet.
                clanlid = await self.bot.repo.lid_op_discord(discord_id)
                if clanlid and clanlid.get("status") == "verlaten":
                    blijft.append(discord_id)
                    continue
                rank = clanlid.get("current_rank") if clanlid else clanleden[discord_id]
                if not await self._word_clanlid(lid, rank, inst, discord_id in oud):
                    blijft.append(discord_id)
            if blijft != nu:
                await self.bot.repo.zet_instelling(VRIENDEN, blijft)

    async def _word_clanlid(self, lid: discord.Member, rank: str | None, inst: Instellingen,
                            oud_lid: bool = False) -> bool:
        try:
            _, gelukt = await self._geef_rank(lid, rank, inst, oud_lid)
            if not gelukt:
                return False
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
