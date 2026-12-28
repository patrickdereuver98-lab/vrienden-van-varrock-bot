"""Elke nacht een back-up van de database in een bucket buiten Supabase.

Er gaat niets naar Discord als het lukt. Lukt het anderhalve dag niet, dan meldt `bewaking` één storing.
Terugzetten: zie DEPLOY.md, "Back-up terugzetten".
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from datetime import datetime, timezone
from typing import Any

from discord.ext import commands, tasks

from src.bot.vvv_bot import VvvBot
from src.db.repository import tijd_van
from src.services import backup_engine as be
from src.services.backup_opslag import BackupOpslag, bucket_uit_omgeving

log = logging.getLogger(__name__)

INSTELLING = "backup_laatst"


class Backup(commands.Cog):
    def __init__(self, bot: VvvBot, opslag: BackupOpslag | None = None) -> None:
        self.bot = bot
        if opslag is None and (config := bucket_uit_omgeving()):
            opslag = BackupOpslag(config)
        self.opslag = opslag
        self.laatste: datetime | None = None
        self.fout: str | None = None
        self.let_op: str | None = None  # wel gemaakt, maar opruimen is overgeslagen of mislukt
        self._geladen = False
        self.ronde.start()

    def cog_unload(self) -> None:
        self.ronde.cancel()

    def controle(self, nu: datetime) -> tuple[bool | None, str]:
        return be.controle(self.opslag is not None, self.laatste, self.fout, nu, self.let_op)

    @tasks.loop(minutes=30)
    async def ronde(self) -> None:
        if self.opslag is None:
            return
        nu = datetime.now(timezone.utc)
        try:
            if not self._geladen:
                stand = await self.bot.repo.instelling(INSTELLING)
                self.laatste = tijd_van(stand["op"]) if isinstance(stand, dict) and stand.get("op") else None
                self._geladen = True
            if be.moet_nu(self.laatste, nu):
                await self.maak(nu)
        except Exception as fout:
            # In het dashboard alleen het soort fout: een bericht van de bucket kan een adres of sleutel-ID bevatten.
            self.fout = f"Laatste poging mislukt ({type(fout).__name__})."
            log.exception("Back-up mislukt")
            await self.bot.repo.log(f"Back-up mislukt: {type(fout).__name__}", "fout", actie="backup")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    async def maak(self, nu: datetime) -> str:
        assert self.opslag is not None
        # Kinderen vóór ouders lezen: komt er tussendoor iets bij, dan zit de ouder er altijd bij.
        tabellen = {t: await self.bot.repo.tabel_inhoud(t, be.TABELLEN[t]) for t in reversed(be.TABELLEN)}
        data = await asyncio.to_thread(be.pak_in, tabellen, nu)
        naam = be.bestandsnaam(nu)
        await self.opslag.bewaar(naam, data)
        # Teruglezen: een back-up die je niet kunt openen is er geen.
        try:
            terug = await asyncio.to_thread(be.pak_uit, await self.opslag.lees(naam))
        except be.BackupFout:
            terug = {}
        if {t: len(r) for t, r in terug.items()} != {t: len(r) for t, r in tabellen.items()}:
            with contextlib.suppress(Exception):
                await self.opslag.verwijder([naam])  # anders pakt "laatste" bij het terugzetten deze
            raise be.BackupFout("De back-up in de bucket is niet compleet.")
        rijen = sum(len(r) for r in tabellen.values())
        await self.bot.repo.zet_instelling(INSTELLING, {
            "op": nu.isoformat(), "bestand": naam, "rijen": rijen, "bytes": len(data)})
        self.laatste, self.fout = nu, None
        await self.bot.repo.log(f"Back-up gemaakt: {rijen} regels, {len(data) / 1e6:.1f} MB.", actie="backup")
        await self._ruim_op(tabellen, nu)
        return naam

    async def _ruim_op(self, nieuw: dict[str, list[dict[str, Any]]], nu: datetime) -> None:
        """Pas als de nieuwe er goed staat, en alleen als die niet ineens veel kleiner is dan wat we weggooien."""
        assert self.opslag is not None
        try:
            oud = be.op_te_ruimen(await self.opslag.namen(be.MAP), nu)
            if oud:
                vorige = await asyncio.to_thread(be.pak_uit, await self.opslag.lees(oud[-1]))
                if verschil := be.gekrompen(vorige, nieuw):
                    self.let_op = f"Oude back-ups blijven staan: {verschil}. Klopt dat niet, zet dan een oude terug."
                    await self.bot.repo.log(self.let_op, "fout", actie="backup")
                    return
                await self.opslag.verwijder(oud)
            self.let_op = None
        except Exception as fout:
            self.let_op = f"De back-up is gemaakt, maar oude opruimen mislukte ({type(fout).__name__})."
            log.exception("Oude back-ups opruimen mislukt")
            await self.bot.repo.log(self.let_op, "fout", actie="backup")


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Backup(bot))
