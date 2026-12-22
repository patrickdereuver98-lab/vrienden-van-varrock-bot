"""WOM-sync, 99/Max-felicitaties en automatische rank-ups.

Rank-ups komen niet los in Discord: per dag is er één bericht in #ranks met alle
rank-ups van die dag. De sync-samenvatting staat alleen in het dashboard-logboek.

De cog plant en post; alle rekenwerk zit in services/sync_service en de engines.
Meldingen volgen het patroon: claim (idempotent) -> post -> bevestig, en bij
een mislukte post wordt de claim vrijgegeven zodat een volgende run het
opnieuw probeert.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands, tasks

from src.bot.commando import staff
from src.bot.vvv_bot import VvvBot, embed
from src.services import sync_service
from src.services.event_engine import lokale_datum
from src.services.gemini_writer import Feiten99, FeitenMax
from src.services.instellingen import Instellingen
from src.services.osrs import metric_label
from src.services.rank_engine import (
    komende_rankups_tekst,
    rank_up_dedupe_sleutel,
    rankup_dag_regels,
    rankup_dag_tekst,
    rankup_dag_titel,
)
from src.services.teksten import tekst_of_standaard, vul_in
from src.services.wom_client import WomFout, WomPauze, wom_melding

log = logging.getLogger(__name__)

# Bewaarde gegevens van het rank-up-bericht van vandaag (bot_settings).
RANKUP_DAGBERICHT = "rankup_dagbericht"

# Tussen de dagelijkse syncs door: elk uur de ledenlijst (ranks, wie erbij en weg is; één WOM-verzoek)
# en alleen de skills waarin iemand bijna 99 is.
SNELLE_CHECK_MINUTEN = 60


class Progressie(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self._sync_slot = asyncio.Lock()
        self._laatste_rankcheck: datetime | None = None
        self._laatste_99_check: datetime | None = None
        self.planner.start()

    def cog_unload(self) -> None:
        self.planner.cancel()

    # ------------------------------------------------------------------ planner
    @tasks.loop(minutes=5)
    async def planner(self) -> None:
        try:
            inst = await self.bot.instellingen()
            nu = datetime.now(timezone.utc)
            laatste = datetime.fromisoformat(inst.last_wom_sync) if inst.last_wom_sync else None
            # Tijdens een WOM-pauze (rate limit) geen nieuwe sync starten; de volgende ronde kijkt opnieuw.
            if ((laatste is None or nu - laatste >= timedelta(minutes=inst.sync_interval_minutes))
                    and not self.bot.wom.pauze_resterend):
                await self.volledige_sync(inst)
                self._laatste_99_check = nu  # de volledige sync heeft de levels net bijgewerkt
            elif ((self._laatste_99_check is None
                   or nu - self._laatste_99_check >= timedelta(minutes=SNELLE_CHECK_MINUTEN))
                  and not self.bot.wom.pauze_resterend):
                self._laatste_99_check = nu
                await self.ledencheck(inst)
                await self.snelle_99_check(inst)
            if (self._laatste_rankcheck is None
                    or nu - self._laatste_rankcheck >= timedelta(minutes=inst.rank_check_interval_minutes)):
                self._laatste_rankcheck = nu
                inst = await self.bot.instellingen()
                await self.rankcheck(inst)
                await self.werk_rankup_overzicht_bij(inst)
        except Exception:
            log.exception("Planner-ronde mislukt")

    @planner.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    # ------------------------------------------------------------------ sync
    async def volledige_sync(self, inst: Instellingen) -> str:
        if self._sync_slot.locked():
            return "Er loopt al een sync."
        async with self._sync_slot:
            run = await self.bot.repo.start_run("wom_sync")
            details: dict = {}
            try:
                leden, ranks = await self._sync_leden(inst)
                # Ook bewaren als de levels hierna mislukken: de ledenwijzigingen zijn dan al verwerkt.
                details = sync_service.leden_details(leden, ranks)
                levels = await sync_service.sync_levels(self.bot.repo, self.bot.wom, inst.wom_group_id)
            except WomFout as fout:
                await self.bot.repo.eind_run(run, False, {**details, "fout": str(fout)})
                log.warning("WOM-sync mislukt: %s", fout)
                # Alleen in het logboek: een echte WOM-storing meldt de bewaking één keer in Discord.
                if self.bot.wom_demper.mag("wom"):
                    tekst = (wom_melding(self.bot.wom.pauze_resterend) if isinstance(fout, WomPauze)
                             else f"WOM-sync mislukt: {fout}.")
                    await self.bot.repo.log(f"⚠️ {tekst}", "waarschuwing")
                return f"Sync mislukt: {fout}"
            except Exception as fout:
                # Ook bij een onverwachte fout de run afsluiten, anders blijft hij op 'bezig' staan.
                log.exception("WOM-sync gecrasht")
                await self.bot.repo.eind_run(run, False, {**details, "fout": type(fout).__name__})
                await self.bot.log_staff(f"❌ WOM-sync gecrasht ({type(fout).__name__}); zie de serverlogs.",
                                         inst, niveau="fout")
                return "Sync mislukt door een interne fout. Kijk in het logboek."
            self.bot.wom_demper.reset("wom")
            await self.bot.repo.zet_instelling("last_wom_sync", datetime.now(timezone.utc).isoformat())
            details |= {
                "accounts": levels.accounts_bijgewerkt, "baseline": levels.baseline_vastgelegd,
                "nieuwe_mijlpalen": len(levels.nieuwe_mijlpalen),
            }
            await self.bot.repo.eind_run(run, True, details)

            await self._verwerk_mijlpalen(levels, inst)

            # Alleen in het dashboard-logboek (en bij Leden: wie nog gekoppeld moet worden),
            # niet in #bot-logs. Fouten en waarschuwingen gaan wel naar Discord.
            samenvatting, _ = sync_service.sync_samenvatting(leden, levels, ranks)
            await self.bot.repo.log(f"🔄 {samenvatting}")
            return samenvatting

    async def _sync_leden(self, inst: Instellingen, naamgeschiedenis: bool = True
                          ) -> tuple[sync_service.LedenSyncResultaat, sync_service.WomRankResultaat]:
        """Leden en ranks uit WOM verwerken, inclusief Discord-rollen en ✅ onder rank-up-berichten."""
        repo = self.bot.repo
        tiers = await repo.rank_tiers()
        leden = await sync_service.sync_leden(repo, self.bot.wom, inst.wom_group_id, {t.name for t in tiers},
                                              naamgeschiedenis)
        ranks = sync_service.WomRankResultaat()
        try:
            vandaag = lokale_datum(datetime.now(timezone.utc), inst.timezone)
            ranks = await sync_service.verwerk_wom_ranks(repo, leden, tiers, vandaag)
            if not inst.test_mode:
                per_naam = {t.name: t for t in tiers}
                for r in ranks.overgenomen:
                    if r.discord_id:
                        await self._zet_rol(int(r.discord_id), r.van, r.naar, per_naam, inst)
            taken = self.bot.get_cog("Taken")
            if ranks.afgevinkt and taken is not None:
                await taken.vink_rankups(ranks.afgevinkt)
        except Exception:
            # De leden zijn al verwerkt: wie erbij en weg is moet hoe dan ook bewaard worden.
            log.exception("Ranks uit WOM verwerken mislukt")
            ranks.mislukt += 1
        if ranks.mislukt:
            await repo.log("⚠️ Niet alle ranks uit WOM zijn verwerkt; de bot probeert het over een uur opnieuw.",
                           "waarschuwing")
        return leden, ranks

    async def ledencheck(self, inst: Instellingen) -> str:
        """Tussendoor: alleen de ledenlijst van WOM (één verzoek). Schrijft alleen iets op bij nieuws."""
        if self._sync_slot.locked():
            return "Er loopt al een sync."
        async with self._sync_slot:
            try:
                leden, ranks = await self._sync_leden(inst, naamgeschiedenis=False)
                if not sync_service.is_ledennieuws(leden, ranks):
                    return "Ledencheck: niets nieuws."
                run = await self.bot.repo.start_run("leden_check")
                await self.bot.repo.eind_run(run, True, sync_service.leden_details(leden, ranks))
            except WomFout as fout:
                # Stil: de volgende ronde probeert het opnieuw, de dagelijkse sync meldt storingen.
                log.warning("Ledencheck mislukt: %s", fout)
                return f"Ledencheck mislukt: {fout}"
            except Exception as fout:
                log.exception("Ledencheck gecrasht")
                await self.bot.repo.log(f"❌ Ledencheck gecrasht ({type(fout).__name__}); zie de serverlogs.", "fout")
                return "Ledencheck mislukt door een interne fout."
            tekst, _ = sync_service.sync_samenvatting(leden, sync_service.LevelSyncResultaat(), ranks, "Ledencheck")
            await self.bot.repo.log(f"🔄 {tekst}")
            return tekst

    async def snelle_99_check(self, inst: Instellingen) -> str:
        """Alleen de skills waarin iemand bijna 99 is: een paar WOM-calls in plaats van 24."""
        if self._sync_slot.locked():
            return "Er loopt al een sync."
        async with self._sync_slot:
            try:
                skills, levels = await sync_service.check_99s(self.bot.repo, self.bot.wom, inst.wom_group_id)
            except WomFout as fout:
                # Stil: de volgende ronde probeert het opnieuw, de dagelijkse sync meldt storingen.
                log.warning("Snelle 99-check mislukt: %s", fout)
                return f"99-check mislukt: {fout}"
            except Exception:
                log.exception("Snelle 99-check gecrasht")
                return "99-check mislukt door een interne fout."
            await self._verwerk_mijlpalen(levels, inst)
            tekst = (f"99-check: {len(skills)} skills bekeken, "
                     f"{len(levels.nieuwe_mijlpalen)} nieuwe 99/max.")
            log.info(tekst)
            return tekst

    async def _verwerk_mijlpalen(self, levels: sync_service.LevelSyncResultaat, inst: Instellingen) -> None:
        if inst.aan("felicitaties"):
            teksten = await self.bot.teksten()
            for nm in levels.nieuwe_mijlpalen:
                await self._post_mijlpaal(nm, inst, teksten)
        else:
            # Uitgeschakeld: wel vastleggen (niet gepost), zodat er later geen inhaalgolf komt.
            for nm in levels.nieuwe_mijlpalen:
                await self.bot.repo.claim_melding(nm.mijlpaal.soort, nm.mijlpaal.dedupe_sleutel,
                                                  member_id=nm.member_id, posted=False,
                                                  payload={"skill": nm.mijlpaal.skill, "rsn": nm.rsn})

    async def _post_mijlpaal(self, nm: sync_service.NieuweMijlpaal, inst: Instellingen,
                             teksten: dict[str, str]) -> None:
        m = nm.mijlpaal
        if not await self.bot.repo.claim_melding(m.soort, m.dedupe_sleutel, member_id=nm.member_id,
                                                 payload={"skill": m.skill, "rsn": nm.rsn}):
            return
        mention = f"<@{nm.discord_id}>" if nm.discord_id else None
        if m.soort == "max":
            tekst = await self.bot.gemini.schrijf_max(
                FeitenMax(nm.rsn, mention, m.aantal_99s),
                sjabloon=tekst_of_standaard("felicitatie_max", teksten), ai=inst.aan("ai_teksten"), prompts=teksten)
            e = embed(f"🏆 {nm.rsn} is MAX!", tekst)
        else:
            tekst = await self.bot.gemini.schrijf_99(
                Feiten99(nm.rsn, mention, m.skill or "", m.aantal_99s),
                sjabloon=tekst_of_standaard("felicitatie_99", teksten), ai=inst.aan("ai_teksten"), prompts=teksten)
            e = embed(f"🎉 99 {metric_label(m.skill or '')} voor {nm.rsn}!", tekst)
        bericht = await self.bot.stuur("gz", mention, embed=e, instellingen=inst)
        if bericht is None:
            await self.bot.repo.geef_claim_vrij(m.dedupe_sleutel)
            return
        await self.bot.repo.bevestig_melding(m.dedupe_sleutel, bericht.channel.id, bericht.id)

    # ------------------------------------------------------------------ ranks
    async def rankcheck(self, inst: Instellingen) -> str:
        if not inst.aan("rankups"):
            return "Automatische rank-ups staan uit (zet ze aan in het dashboard)."
        vandaag = lokale_datum(datetime.now(timezone.utc), inst.timezone)
        promoties, vlaggen = await sync_service.rank_kandidaten(self.bot.repo, vandaag)
        for k in vlaggen:
            await self.bot.repo.werk_lid_bij(k.besluit.member_id, {"skip_auto_rank_until_eligible": False})
        tiers = {t.name: t for t in await self.bot.repo.rank_tiers()}
        gepost = await self._meld_promoties(promoties, tiers, inst, await self.bot.teksten(), vandaag)
        return f"Rank-check klaar: {gepost} rank-ups gemeld, {len(vlaggen)} 'te hoge rank'-vlaggen opgeheven."

    async def _meld_promoties(self, promoties: list[sync_service.RankKandidaat], tiers: dict,
                              inst: Instellingen, teksten: dict[str, str], vandaag) -> int:
        """Alle rank-ups van deze check in één bericht. Per dag is er één bericht in #ranks:
        komen er later die dag nog rank-ups bij, dan wordt dat bericht aangevuld."""
        geclaimd: list[tuple[sync_service.RankKandidaat, str]] = []
        regels: list[str] = []
        for k in promoties:
            b = k.besluit
            sleutel = rank_up_dedupe_sleutel(b.member_id, b.naar_rank or "")
            if inst.test_mode:
                # In testmodus niets definitiefs: aparte sleutel en de rank blijft staan,
                # zodat de echte melding alsnog komt zodra de testmodus uit gaat.
                sleutel = f"test:{sleutel}"
            if not await self.bot.repo.claim_melding("rank_up", sleutel, member_id=b.member_id,
                                                     payload={"van": b.van_rank, "naar": b.naar_rank,
                                                              "dagen": b.dagen_in_clan}):
                continue
            discord_id = k.member.get("discord_id")
            regels.append(vul_in(tekst_of_standaard("rankup", teksten), {
                "rsn": k.rsn or "onbekend", "wie": f"<@{discord_id}>" if discord_id else "(niet in Discord)",
                "dagen": b.dagen_in_clan, "van": b.van_rank, "naar": b.naar_rank,
            }).strip())
            geclaimd.append((k, sleutel))
        if not geclaimd:
            return 0

        bericht = await self._plaats_rankup_dagbericht(regels, vandaag, inst)
        if bericht is None:
            for _, sleutel in geclaimd:
                await self.bot.repo.geef_claim_vrij(sleutel)
            return 0
        for k, sleutel in geclaimd:
            await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)
            if inst.test_mode:
                continue
            b = k.besluit
            await self.bot.repo.werk_lid_bij(b.member_id, {
                "current_rank": b.naar_rank, "skip_auto_rank_until_eligible": False,
            })
            await self.bot.repo.log_rank_wijziging(b.member_id, b.van_rank, b.naar_rank or "", "auto")
            if k.member.get("discord_id"):
                await self._zet_rol(int(k.member["discord_id"]), b.van_rank, b.naar_rank, tiers, inst)
        return len(geclaimd)

    async def _plaats_rankup_dagbericht(self, nieuw: list[str], vandaag, inst: Instellingen
                                        ) -> discord.Message | None:
        kanaal_id = inst.kanaal_voor("ranks")
        opgeslagen = await self.bot.repo.instelling(RANKUP_DAGBERICHT)
        regels, bestaand = rankup_dag_regels(opgeslagen, vandaag, kanaal_id, nieuw)
        bericht: discord.Message | None = None
        if bestaand:
            kanaal = await self.bot._kanaal(kanaal_id)
            if isinstance(kanaal, discord.TextChannel | discord.Thread):
                try:
                    # Mentions in een bewerkt bericht pingen niet opnieuw; alleen nieuwe namen tellen.
                    bericht = await kanaal.get_partial_message(int(bestaand)).edit(
                        embed=self._rankup_embed(regels, vandaag))
                except discord.HTTPException:
                    bericht = None  # weggehaald of geen rechten: dan een nieuw bericht
        if bericht is None:
            regels = list(nieuw)
            bericht = await self.bot.stuur("ranks", None, embed=self._rankup_embed(regels, vandaag),
                                           instellingen=inst)
        if bericht is not None:
            await self.bot.repo.zet_instelling(RANKUP_DAGBERICHT, {
                "datum": vandaag.isoformat(), "kanaal": str(bericht.channel.id), "bericht": str(bericht.id),
                "regels": regels,
            })
        return bericht

    @staticmethod
    def _rankup_embed(regels: list[str], vandaag) -> discord.Embed:
        e = embed(rankup_dag_titel(vandaag, len(regels)), rankup_dag_tekst(regels))
        e.set_footer(text="Staff: ken de ranks ook in-game toe. Zodra Wise Old Man de nieuwe ranks ziet, "
                          "zet de bot hier zelf ✅.")
        return e

    @commands.Cog.listener()
    async def on_raw_reaction_add(self, payload: discord.RawReactionActionEvent) -> None:
        """✅ van staff onder het rank-up-bericht = in-game toegekend (zichtbaar in het dashboard)."""
        if str(payload.emoji) != "✅" or payload.user_id == getattr(self.bot.user, "id", None):
            return
        lid = payload.member
        if lid is None or not lid.guild_permissions.manage_guild:
            return
        # Eén dagbericht bevat meerdere rank-ups: ✅ vinkt ze allemaal af.
        for melding in await self.bot.repo.meldingen_op_bericht(str(payload.message_id)):
            if melding.get("kind") == "rank_up" and not melding.get("afgevinkt_op"):
                await self.bot.repo.vink_melding_af(melding["id"], f"discord:{lid.display_name}")

    async def werk_rankup_overzicht_bij(self, inst: Instellingen) -> None:
        """Eén vast bericht in het rank-kanaal met de rank-ups van de komende 14 dagen; wordt bijgewerkt."""
        if not inst.aan("rankups"):
            return
        vandaag = lokale_datum(datetime.now(timezone.utc), inst.timezone)
        regels = await sync_service.komende_rankups_lijst(self.bot.repo, vandaag, binnen_dagen=14)
        e = embed("📅 Rank-ups de komende 2 weken", komende_rankups_tekst(regels))
        e.set_footer(text="Zelf kijken: /mijnrank · zoeken: /rankups dagen:90 rank:Warden")
        opgeslagen = await self.bot.repo.instelling("rank_overzicht_bericht") or {}
        kanaal_id = inst.kanaal_voor("ranks")
        if kanaal_id and str(opgeslagen.get("kanaal")) == str(kanaal_id) and opgeslagen.get("bericht"):
            kanaal = self.bot.get_channel(int(kanaal_id))
            try:
                if isinstance(kanaal, discord.abc.Messageable):
                    await kanaal.get_partial_message(int(opgeslagen["bericht"])).edit(embed=e)
                    return
            except discord.HTTPException:
                pass  # weggehaald of geen rechten: dan een nieuw bericht
        nieuw = await self.bot.stuur("ranks", None, embed=e, instellingen=inst)
        if nieuw:
            await self.bot.repo.zet_instelling("rank_overzicht_bericht",
                                               {"kanaal": str(nieuw.channel.id), "bericht": str(nieuw.id)})

    async def zet_rol_voor_lid(self, member_id: str, van: str | None, inst: Instellingen) -> str:
        """Discord-rol gelijkzetten met de rank in de database (na een wijziging in het dashboard)."""
        lid = await self.bot.repo.lid(member_id)
        if lid is None:
            raise RuntimeError("lid niet gevonden")
        if not lid.get("discord_id"):
            return "Geen Discord gekoppeld; alleen de rank in de database is aangepast."
        tiers = {t.name: t for t in await self.bot.repo.rank_tiers()}
        naar = lid.get("current_rank")
        if not getattr(tiers.get(naar or ""), "discord_role_id", None):
            return f"Aan {naar} is geen Discord-rol gekoppeld (Instellingen › rank-ladder)."
        await self._zet_rol(int(lid["discord_id"]), van, naar, tiers, inst)
        return f"Discord-rol bijgewerkt naar {naar}."

    async def _zet_rol(self, discord_id: int, van: str | None, naar: str | None, tiers: dict,
                       inst: Instellingen) -> None:
        guild = self.bot.guild()
        nieuw = tiers.get(naar or "")
        if guild is None or nieuw is None or not nieuw.discord_role_id:
            return
        try:
            lid = guild.get_member(discord_id) or await guild.fetch_member(discord_id)
            rol = guild.get_role(int(nieuw.discord_role_id))
            if rol is None:
                await self._waarschuw(f"Rol voor {naar} bestaat niet meer (ID {nieuw.discord_role_id}).", inst)
                return
            if rol >= guild.me.top_role:
                await self._waarschuw(
                    f"Kan {rol.mention} niet geven aan {lid.mention}: mijn rol staat te laag in de lijst.", inst)
                return
            oud = tiers.get(van or "")
            if oud and oud.discord_role_id:
                oude_rol = guild.get_role(int(oud.discord_role_id))
                if oude_rol and oude_rol in lid.roles and oude_rol < guild.me.top_role:
                    await lid.remove_roles(oude_rol, reason=f"Nieuwe rank: {naar}")
            await lid.add_roles(rol, reason=f"Nieuwe rank: {naar}")
        except discord.NotFound:
            await self._waarschuw(f"Discord-lid {discord_id} niet gevonden voor rank-up naar {naar}.", inst)
        except discord.Forbidden:
            await self._waarschuw(f"Geen rechten om rollen aan te passen voor <@{discord_id}> ({naar}).", inst)
        except discord.HTTPException as fout:
            await self._waarschuw(f"Rol toekennen mislukt voor <@{discord_id}>: {fout}", inst)

    async def _waarschuw(self, tekst: str, inst: Instellingen) -> None:
        await self.bot.log_staff(f"⚠️ {tekst}", inst, niveau="waarschuwing")

    # ------------------------------------------------------------------ commands
    @commands.hybrid_command(name="sync", description="(Staff) Nu leden en levels ophalen bij WOM")
    @staff
    async def sync(self, ctx: commands.Context) -> None:
        await ctx.defer(ephemeral=True)
        tekst = await self.volledige_sync(await self.bot.instellingen())
        await ctx.send(tekst[:1900], ephemeral=True)

    @commands.hybrid_command(name="rankcheck", description="(Staff) Ranks nu controleren")
    @staff
    async def rankcheck_cmd(self, ctx: commands.Context) -> None:
        await ctx.defer(ephemeral=True)
        tekst = await self.rankcheck(await self.bot.instellingen())
        await ctx.send(tekst, ephemeral=True)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Progressie(bot))
