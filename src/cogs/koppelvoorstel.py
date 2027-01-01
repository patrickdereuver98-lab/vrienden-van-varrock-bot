"""Suggesties voor koppelen: wie in Discord hoort bij welke RSN?

Elke paar minuten bewaart de bot wie er in de server zit en rekent hij de suggesties uit
(koppel_match), voor het dashboard (Leden > Koppelen). Een nieuw clanlid krijgt één bericht in het
staffkanaal: ✅ koppelt, ❌ wijst af, en met "Zelf kiezen" zoekt staff iemand anders op.
De uitkomst komt in datzelfde bericht (les 19).
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

import discord
from discord.ext import commands, tasks

from src.bot.commando import is_staff, is_staff_lid
from src.bot.knoppen import KiesKnop, kies_view
from src.bot.vvv_bot import VvvBot
from src.services import koppel_service
from src.services import koppel_voorstel_service as kv
from src.services.instellingen import Instellingen
from src.services.koppel_match import Voorstel, kies_voor_melding

log = logging.getLogger(__name__)

HANGT = timedelta(minutes=10)
JA, NEE = "✅", "❌"
schoon = discord.utils.escape_markdown


class KoppelVoorstel(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        # Eén tegelijk: twee staffleden die samen klikken, of een klik midden in een ronde.
        self._slot = asyncio.Lock()
        self.ronde.start()

    async def cog_load(self) -> None:
        self.bot.add_dynamic_items(KiesKnop)

    def cog_unload(self) -> None:
        self.ronde.cancel()

    @tasks.loop(minutes=5)
    async def ronde(self) -> None:
        try:
            async with self._slot:
                await self.verwerk(await self.bot.instellingen(), datetime.now(timezone.utc))
        except Exception:
            log.exception("Koppelronde mislukt")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    def _discord_leden(self) -> list[dict[str, Any]] | None:
        """Mensen in de server; None zolang Discord de ledenlijst nog niet helemaal gaf."""
        guild = self.bot.guild()
        if guild is None or not guild.chunked:
            return None
        return [{"discord_id": str(m.id), "naam": m.name, "weergavenaam": m.display_name,
                 "globale_naam": m.global_name or "",
                 "server_sinds": m.joined_at.isoformat() if m.joined_at else None}
                for m in guild.members if not m.bot]

    async def verwerk(self, inst: Instellingen, nu: datetime) -> None:
        rijen = self._discord_leden()
        if not rijen:
            return
        stand = await kv.ververs(self.bot.repo, rijen, inst.timezone, nu)
        meldingen = await self.bot.repo.koppel_meldingen()
        for m in [m for m in meldingen if m["status"] == "open" and not m.get("bericht_id")
                  and nu - kv.tijd(m["created_at"]) > HANGT]:
            # De bot stopte tussen claimen en posten: opnieuw proberen.
            await self.bot.repo.verwijder_koppel_melding(m["member_id"])
            meldingen.remove(m)
        for m in meldingen:
            if m["status"] == "open" and m.get("bericht_id"):
                await self._werk_bij(m, stand)
        landing = self.bot.get_cog("Landing")
        if landing is not None:
            clanleden = {str(lid["discord_id"]): lid.get("current_rank") for lid in stand.leden.values()
                         if lid.get("discord_id") and lid["status"] != "verlaten"}
            await landing.ruim_ontkoppeld_op(inst)
            await landing.ruim_vertrokken_op(inst)
            await landing.ruim_vrienden_op(clanleden, inst)
        sinds = await kv.vanaf(self.bot.repo, inst.aan("koppelen"), nu)
        if sinds is None:
            return
        gemeld = {m["member_id"] for m in meldingen}
        for member_id, zelf in stand.net_gekoppeld.items():
            lid = stand.leden.get(member_id)
            if lid and member_id not in gemeld and kv.tijd(lid["created_at"]) > sinds:
                await self._meld_gekoppeld(lid, zelf, inst)
        for lid in kv.nieuwe_leden(stand, gemeld, sinds):
            await self._meld(lid, stand.voorstellen.get(lid["id"], []), inst)

    # ------------------------------------------------------------------ berichten
    def _wie(self, discord_id: str | None) -> str | None:
        guild = self.bot.guild()
        lid = guild.get_member(int(discord_id)) if guild and discord_id else None
        if lid is None:
            return None
        naam = schoon(lid.display_name)
        return naam if lid.display_name.lower() == lid.name.lower() else f"{naam} (@{schoon(lid.name)})"

    async def _meld(self, lid: dict[str, Any], voorstellen: list[Voorstel], inst: Instellingen) -> None:
        """Eén bericht per nieuw lid: eerst claimen, dan posten, dan het bericht vastleggen (les 2)."""
        if not await self.bot.repo.claim_koppel_melding(lid["id"]):
            return
        v = kies_voor_melding(voorstellen, None)
        wie = self._wie(v.discord_id) if v else None
        bericht = None
        try:
            bericht = await self.bot.stuur(
                "koppelen" if inst.kanaal_voor("koppelen") else "bot_logs",
                kv.tekst_open(schoon(kv.rsn_van(lid)), wie, schoon(v.reden) if v else None), instellingen=inst,
                view=kies_view(lid["id"]))
        finally:
            if bericht is None:
                await self.bot.repo.verwijder_koppel_melding(lid["id"])
        if bericht is None:
            return
        await self.bot.repo.werk_koppel_melding_bij(lid["id"], {
            "kanaal_id": str(bericht.channel.id), "bericht_id": str(bericht.id),
            "discord_id": v.discord_id if v and wie else None})
        if wie:
            await self._zet_reacties(bericht)

    async def _meld_gekoppeld(self, lid: dict[str, Any], zelf: bool, inst: Instellingen) -> None:
        """Nieuw lid dat al gekoppeld is: hetzelfde ene bericht, maar er valt niets te kiezen.

        Lukt posten niet, dan komt er geen tweede poging: de koppeling staat al in het logboek."""
        if not await self.bot.repo.claim_koppel_melding(lid["id"]):
            return
        await self.bot.repo.werk_koppel_melding_bij(lid["id"], {"status": "klaar"})
        wie = self._wie(lid.get("discord_id")) or schoon(lid.get("discord_name") or "een Discord-account")
        await self.bot.stuur("koppelen" if inst.kanaal_voor("koppelen") else "bot_logs",
                             kv.tekst_vanzelf(schoon(kv.rsn_van(lid)), wie, zelf), instellingen=inst)

    async def _zet_reacties(self, bericht: discord.Message | discord.PartialMessage) -> None:
        with contextlib.suppress(discord.HTTPException):
            for r in (JA, NEE):
                await bericht.add_reaction(r)

    async def _bewerk(self, melding: dict[str, Any], tekst: str, *, open_: bool, kiezen: bool = False) -> bool:
        """Het bestaande bericht aanpassen: `open_` = knop laten staan, `kiezen` = ✅ en ❌ eronder.

        False = later opnieuw. Een weggehaald bericht is klaar."""
        try:
            kanaal = await self.bot._kanaal(int(melding["kanaal_id"]))
            if kanaal is None:
                return False
            bericht = kanaal.get_partial_message(int(melding["bericht_id"]))
            await bericht.edit(content=tekst, view=kies_view(melding["member_id"]) if open_ else None,
                               allowed_mentions=discord.AllowedMentions.none())
        except discord.NotFound:
            return True
        except discord.HTTPException as fout:
            log.warning("Koppelbericht bijwerken mislukt: %s", fout)
            return False
        # Oude klikken weg. Zonder 'Berichten beheren' lukt dat alleen voor de reacties van de bot zelf.
        try:
            await bericht.clear_reactions()
        except discord.HTTPException:
            for r in (JA, NEE):
                with contextlib.suppress(discord.HTTPException):
                    await bericht.remove_reaction(r, self.bot.user)
        if kiezen:
            await self._zet_reacties(bericht)
        return True

    async def _rond_af(self, melding: dict[str, Any], tekst: str) -> None:
        if await self._bewerk(melding, tekst, open_=False):
            await self.bot.repo.werk_koppel_melding_bij(melding["member_id"], {"status": "klaar", "discord_id": None})

    async def _toon(self, melding: dict[str, Any], lid: dict[str, Any], v: Voorstel | None) -> None:
        """Zet een (andere) suggestie in het bericht."""
        wie = self._wie(v.discord_id) if v else None
        nieuw = v.discord_id if v and wie else None
        # Eerst vastleggen: een klik hoort nooit bij iemand anders dan er in het bericht staat.
        await self.bot.repo.werk_koppel_melding_bij(melding["member_id"], {"discord_id": None})
        gelukt = await self._bewerk(melding, kv.tekst_open(schoon(kv.rsn_van(lid)), wie,
                                                           schoon(v.reden) if v else None),
                                    open_=True, kiezen=bool(wie))
        # Mislukt: het oude voorstel staat er nog, dus dat blijft staan en de volgende ronde probeert het opnieuw.
        await self.bot.repo.werk_koppel_melding_bij(melding["member_id"], {
            "discord_id": nieuw if gelukt else melding.get("discord_id")})

    async def _werk_bij(self, melding: dict[str, Any], stand: kv.Stand) -> None:
        """Open bericht bijhouden: elders gekoppeld, vertrokken, of nu wel een (betere) match."""
        lid = stand.leden.get(melding["member_id"])
        if lid is None:
            return
        rsn = schoon(kv.rsn_van(lid))
        if lid.get("discord_id"):
            wie = self._wie(lid["discord_id"]) or schoon(lid.get("discord_name") or "een Discord-account")
            await self._rond_af(melding, kv.tekst_gekoppeld(rsn, wie))
        elif lid.get("status") == "verlaten":
            await self._rond_af(melding, kv.tekst_weg(rsn))
        else:
            v = kies_voor_melding(stand.voorstellen.get(lid["id"], []), melding.get("discord_id"))
            if (v.discord_id if v else None) != melding.get("discord_id"):
                await self._toon(melding, lid, v)

    # ------------------------------------------------------------------ ✅ en ❌
    @commands.Cog.listener()
    async def on_raw_reaction_add(self, payload: discord.RawReactionActionEvent) -> None:
        emoji, lid = str(payload.emoji), payload.member
        if payload.guild_id is None or emoji not in (JA, NEE) or lid is None or lid.bot:
            return
        if payload.guild_id != self.bot.guild_id() or not is_staff(lid, await self.bot.instellingen()):
            return
        try:
            gezien = await self.bot.repo.koppel_melding_op_bericht(str(payload.message_id))
            if not gezien or not gezien.get("discord_id"):
                return
            async with self._slot:
                # Opnieuw lezen: klikte een collega net eerder, dan staat er nu misschien iemand anders.
                melding = await self.bot.repo.koppel_melding_op_bericht(str(payload.message_id))
                if melding and melding["status"] == "open" and melding.get("discord_id") == gezien["discord_id"]:
                    await self._besluit(melding, emoji == JA, lid.display_name)
        except Exception:
            log.exception("Reactie op koppelbericht mislukt")

    async def _besluit(self, melding: dict[str, Any], ja: bool, door: str) -> None:
        repo = self.bot.repo
        lid = await repo.lid_met_accounts(melding["member_id"])
        if lid is None:
            return
        rsn, discord_id = kv.rsn_van(lid), melding["discord_id"]
        guild = self.bot.guild()
        persoon = guild.get_member(int(discord_id)) if guild else None
        wie = self._wie(discord_id) or "dit Discord-account"
        voorstellen = await repo.koppel_voorstellen(lid["id"])
        if ja and any(r["discord_id"] == discord_id and r.get("afgewezen_op") for r in voorstellen):
            await self._volgende(melding, lid)  # net afgewezen in het dashboard
            return
        if ja:
            if persoon is None:
                return  # net uit de server; de volgende ronde past het bericht aan
            uitkomst = await koppel_service.koppel(repo, discord_id, persoon.display_name, rsn)
            if uitkomst.ok:
                await repo.log(f"🔗 {door} koppelde {persoon.display_name} aan {rsn} (✅ in Discord).",
                               door=f"discord:{door}", actie="lid.koppelen")
                await self._rond_af(melding, kv.tekst_gekoppeld(schoon(rsn), wie, schoon(door)))
                await self._rank_rol(discord_id)
            else:
                # RSN of persoon is intussen al gekoppeld: de volgende ronde zet de juiste stand in het bericht.
                await repo.log(f"⚠️ Koppelen van {rsn} via ✅ lukte niet: {uitkomst.boodschap}",
                               "waarschuwing", door=f"discord:{door}", actie="lid.koppelen")
            return
        await repo.wijs_koppel_voorstel_af(lid["id"], discord_id, f"discord:{door}")
        await repo.log(f"{door}: {rsn} hoort niet bij {persoon.display_name if persoon else discord_id}.",
                       door=f"discord:{door}", actie="lid.koppelsuggestie")
        await self._volgende(melding, lid)

    async def _rank_rol(self, discord_id: str) -> None:
        landing = self.bot.get_cog("Landing")
        if landing is not None:
            await landing.na_koppelen(discord_id)

    async def _volgende(self, melding: dict[str, Any], lid: dict[str, Any]) -> None:
        over = [Voorstel(r["member_id"], r["discord_id"], r["score"], r["reden"])
                for r in await self.bot.repo.koppel_voorstellen(lid["id"]) if not r.get("afgewezen_op")]
        await self._toon(melding, lid, kies_voor_melding(over, None))

    # ------------------------------------------------------------------ knop "Zelf kiezen"
    async def mag_kiezen(self, gebruiker: discord.abc.User) -> bool:
        return await is_staff_lid(self.bot, gebruiker)

    async def kies(self, staflid: discord.abc.User, member_id: str, persoon: discord.abc.User) -> str:
        if not await self.mag_kiezen(staflid):
            return "Alleen staff kan leden koppelen."
        if persoon.bot:
            return "Dat is een bot. Kies iemand uit de clan."
        async with self._slot:
            lid = await self.bot.repo.lid_met_accounts(member_id)
            if lid is None:
                return "Dit lid bestaat niet meer."
            rsn = kv.rsn_van(lid)
            if lid.get("discord_id"):
                return f"**{schoon(rsn)}** is al gekoppeld."
            if lid.get("status") == "verlaten":
                return f"**{schoon(rsn)}** zit niet meer in de clan."
            door = staflid.display_name
            uitkomst = await koppel_service.koppel_door_staff(self.bot.repo, str(persoon.id), persoon.display_name,
                                                              rsn, f"discord:{door}")
            if not uitkomst.ok:
                return uitkomst.boodschap
            await self._rank_rol(str(persoon.id))
            await self.bot.repo.log(f"🔗 {door} koppelde {persoon.display_name} aan {rsn} (zelf gekozen in Discord).",
                                    door=f"discord:{door}", actie="lid.koppelen")
            melding = next((m for m in await self.bot.repo.koppel_meldingen() if m["member_id"] == member_id), None)
            if melding and melding["status"] == "open" and melding.get("bericht_id"):
                await self._rond_af(melding, kv.tekst_gekoppeld(
                    schoon(rsn), self._wie(str(persoon.id)) or schoon(persoon.display_name), schoon(door)))
            return uitkomst.boodschap


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(KoppelVoorstel(bot))
