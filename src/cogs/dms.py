"""Persoonlijke DM's: rank-up doorgevoerd, event gewonnen en een nieuwe rank na een eventwinst.

Welke DM's er klaarstaan bepalen dm_service en dm_engine. Er komt nooit iets extra's in een
kanaal: staan iemands DM's dicht, dan komt dat alleen in het dashboard-logboek.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands, tasks

from src.bot.vvv_bot import VvvBot
from src.services import dm_service
from src.services.dm_engine import Dm, schrijf_dm
from src.services.instellingen import Instellingen

log = logging.getLogger(__name__)

# Discord ziet veel DM's tegelijk als spam: rustig aan, de rest volgt een minuut later.
MAX_PER_RONDE = 5
PAUZE = 2.0
# Weigert Discord om een andere reden dan dichte DM's (bv. te veel tegelijk), dan even helemaal niets.
AFKOELEN = timedelta(minutes=15)
DMS_DICHT = 50007  # Discord: "Cannot send messages to this user"


class Dms(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self._pauze_tot: datetime | None = None
        self.ronde.start()

    def cog_unload(self) -> None:
        self.ronde.cancel()

    def afkoelt(self, nu: datetime) -> bool:
        return bool(self._pauze_tot and nu < self._pauze_tot)

    def koel_af(self, nu: datetime) -> None:
        """Discord weigerde een DM om een andere reden dan dichte DM's: even niets versturen."""
        self._pauze_tot = nu + AFKOELEN

    @tasks.loop(minutes=1)
    async def ronde(self) -> None:
        try:
            await self.verwerk(await self.bot.instellingen(), datetime.now(timezone.utc))
        except Exception:
            log.exception("DM-ronde mislukt")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    async def verwerk(self, inst: Instellingen, nu: datetime) -> int:
        sinds = await dm_service.vanaf(self.bot.repo, inst.aan("dms"), inst.test_mode, nu)
        if sinds is None or (self._pauze_tot and nu < self._pauze_tot):
            return 0
        if inst.test_mode and not inst.kanaal_voor("ranks"):
            return 0  # geen testkanaal ingesteld
        open_ = await dm_service.openstaande_dms(self.bot.repo, sinds, nu, inst.test_mode)
        if not open_:
            return 0
        teksten = await self.bot.teksten()
        verstuurd = 0
        for i, dm in enumerate(open_[:MAX_PER_RONDE]):
            if i:
                await asyncio.sleep(PAUZE)
            verstuurd += await self._stuur(dm, schrijf_dm(dm, teksten), inst, nu)
            if self._pauze_tot and nu < self._pauze_tot:
                break
        return verstuurd

    async def _stuur(self, dm: Dm, tekst: str, inst: Instellingen, nu: datetime) -> bool:
        repo = self.bot.repo
        sleutel = dm_service.claim_sleutel(dm, inst.test_mode)
        if not await repo.claim_melding("dm", sleutel, member_id=dm.lid.member_id, payload={"soort": dm.tekst_key}):
            return False
        if inst.test_mode:
            # Testmodus: geen DM naar echte leden, wel een voorbeeld in het testkanaal.
            bericht = await self.bot.stuur("ranks", f"Voorbeeld-DM voor {dm.lid.rsn}:\n\n{tekst}", instellingen=inst)
        else:
            try:
                gebruiker = await self.bot.fetch_user(int(dm.lid.discord_id or 0))
            except discord.NotFound:
                await repo.log(f"✉️ Geen DM naar {dm.lid.rsn}: Discord-account bestaat niet meer.", actie="dm.mislukt")
                return False
            except Exception:
                await repo.geef_claim_vrij(sleutel)  # er is nog niets verstuurd
                raise
            try:
                bericht = await gebruiker.send(tekst)
            except discord.HTTPException as fout:
                bericht = None
                if fout.code == DMS_DICHT:
                    # Opnieuw proberen heeft geen zin, dus de claim blijft staan.
                    await repo.log(f"✉️ Geen DM naar {dm.lid.rsn}: DM's staan dicht.", actie="dm.mislukt")
                    return False
                if fout.status == 400:  # Discord keurt dit bericht af; morgen nog steeds
                    await repo.log(f"⚠️ DM naar {dm.lid.rsn} geweigerd door Discord (code {fout.code}).",
                                   "waarschuwing", actie="dm.mislukt")
                    return False
                log.warning("DM %s mislukt (%s, code %s); even pauze", dm.tekst_key, fout.status, fout.code)
                self._pauze_tot = nu + AFKOELEN
        if bericht is None:
            await repo.geef_claim_vrij(sleutel)
            return False
        await repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)
        if not inst.test_mode:
            await repo.log(f"✉️ DM verstuurd naar {dm.lid.rsn} ({OMSCHRIJVING[dm.tekst_key]}).", actie="dm.verstuurd")
        return True


OMSCHRIJVING = {"dm_rankup": "nieuwe rank", "dm_winst": "eventwinst", "dm_winst_rank": "rank na eventwinst"}


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Dms(bot))
