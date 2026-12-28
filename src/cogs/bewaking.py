"""Bewaking van de koppelingen (WOM, Supabase, Gemini, dashboard, back-up) en storingsmeldingen.

Elke 10 minuten één controle per koppeling. Wat een storing is en wanneer er een bericht
komt, beslist `storing_engine` (puur, getest). Per storing komt er één bericht in #bot-logs;
is hij opgelost, dan wordt datzelfde bericht bewerkt. De stand staat in `koppeling_status`,
zodat het dashboard hem op de startpagina kan tonen.
"""

from __future__ import annotations

import contextlib
import logging
from dataclasses import asdict, fields, replace
from datetime import datetime, timedelta, timezone
from typing import Any

import discord
from discord.ext import commands, tasks

from src.bot.vvv_bot import VvvBot
from src.services import storing_engine as se
from src.services.instellingen import Instellingen
from src.services.wom_client import WomFout

log = logging.getLogger(__name__)

INTERVAL_MINUTEN = 10
DASHBOARD_VENSTER = timedelta(minutes=15)
WEBHOOK_NAAM = "VvV bewaking"


def _staat_uit_rij(rij: dict[str, Any]) -> se.KoppelingStaat:
    def tijd(w: Any) -> datetime | None:
        return datetime.fromisoformat(str(w).replace("Z", "+00:00")) if w else None
    return se.KoppelingStaat(
        koppeling=rij["koppeling"], staat=rij.get("staat") or "onbekend", detail=rij.get("detail"),
        sinds=tijd(rij.get("sinds")), fouten_op_rij=int(rij.get("fouten_op_rij") or 0),
        storing_sinds=tijd(rij.get("storing_sinds")), hersteld_op=tijd(rij.get("hersteld_op")),
        kanaal_id=rij.get("kanaal_id"), bericht_id=rij.get("bericht_id"),
    )


def _rij_uit_staat(s: se.KoppelingStaat, nu: datetime) -> dict[str, Any]:
    rij = asdict(s)
    for f in fields(s):
        if isinstance(rij[f.name], datetime):
            rij[f.name] = rij[f.name].isoformat()
    rij["sinds"] = rij["sinds"] or nu.isoformat()
    rij["laatst_gecontroleerd"] = nu.isoformat()
    return rij


class Bewaking(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        # In het geheugen, zodat een Supabase-storing ook gemeld kan worden als de tabel onbereikbaar is.
        self.staten: dict[str, se.KoppelingStaat] = {}
        self._geladen = False
        self._inst: Instellingen | None = None
        self._gemini_stand = (0, 0)
        self._webhook_kanaal: int | None = None  # kanaal waarvoor de uitvalmelding klaarstaat
        self.ronde.start()

    def cog_unload(self) -> None:
        self.ronde.cancel()

    @tasks.loop(minutes=INTERVAL_MINUTEN)
    async def ronde(self) -> None:
        try:
            await self._ronde()
        except Exception:
            log.exception("Bewakingsronde mislukt")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    async def _ronde(self) -> None:
        nu = datetime.now(timezone.utc)
        if not self._geladen:
            await self._laad(nu)

        supabase_ok, supabase_detail = await self._check_supabase()
        if supabase_ok:
            await self._zorg_voor_webhook()
        uitkomsten: dict[str, tuple[bool | None, str | None]] = {
            "supabase": (supabase_ok, supabase_detail),
            "wom": await self._check_wom(),
            "gemini": self._check_gemini(),
        }
        if supabase_ok:
            uitkomsten["dashboard"] = await self._check_dashboard(nu)
            if backup := self.bot.get_cog("Backup"):
                uitkomsten["backup"] = backup.controle(nu)

        for koppeling, (gelukt, detail) in uitkomsten.items():
            oud = self.staten.get(koppeling) or se.KoppelingStaat(koppeling)
            # Het dashboard bundelt zelf al (3+ fouten in 15 min): dan meteen melden.
            drempel = 1 if koppeling == "dashboard" else 2
            nieuw, actie = se.verwerk(oud, gelukt, detail, nu, drempel=drempel,
                                      reset_bij_geen=koppeling == "gemini")
            nieuw = await self._voer_uit(nieuw, actie)
            self.staten[koppeling] = nieuw
            if supabase_ok:
                with contextlib.suppress(Exception):
                    await self.bot.repo.zet_koppeling_status(_rij_uit_staat(nieuw, nu))

    async def _laad(self, nu: datetime) -> None:
        """Eerste ronde: vorige stand inlezen en melden als de bot lang offline was."""
        try:
            self.staten = {r["koppeling"]: _staat_uit_rij(r) for r in await self.bot.repo.koppeling_statussen()}
        except Exception as fout:
            log.warning("Koppelingstatus niet geladen: %s", type(fout).__name__)
            return  # volgende ronde opnieuw
        self._geladen = True
        vorige = self.bot.vorige_hartslag
        tekst = se.offline_tekst(vorige, self.bot.gestart_op) if vorige else None
        if tekst:
            await self.bot.log_staff(tekst, niveau="waarschuwing")

    async def _zorg_voor_webhook(self) -> None:
        """Webhook in #bot-logs klaarzetten, zodat de database kan melden dat de bot zelf weg is.

        Na elke start en bij een ander kanaal; daarna staat hij in `bot_uitval` en is er niets te doen.
        """
        kanaal_id = self._inst.kanaal_voor("bot_logs") if self._inst else None
        if not kanaal_id or kanaal_id == self._webhook_kanaal:
            return
        kanaal = self.bot.get_channel(kanaal_id)
        if not isinstance(kanaal, discord.TextChannel):
            return
        url: str | None = None
        reden: str | None = None
        try:
            eigen = [w for w in await kanaal.webhooks() if w.name == WEBHOOK_NAAM and w.token]
            url = (eigen[0] if eigen else await kanaal.create_webhook(name=WEBHOOK_NAAM)).url
        except discord.Forbidden:
            reden = "De bot mist het recht Webhooks beheren."
        except discord.HTTPException as fout:
            log.warning("Webhook voor de uitvalmelding mislukt: %s", fout)
            return  # volgende ronde opnieuw
        try:
            await self.bot.repo.zet_uitval_webhook(str(kanaal_id), url, reden)
        except Exception as fout:
            log.warning("Webhook niet opgeslagen: %s", type(fout).__name__)
            return
        # Zonder recht elke ronde opnieuw proberen: dan werkt het vanzelf zodra staff het aanzet.
        self._webhook_kanaal = kanaal_id if url else None

    # ------------------------------------------------------------------ controles
    async def _check_supabase(self) -> tuple[bool, str | None]:
        try:
            self._inst = await self.bot.instellingen()
            return True, None
        except Exception as fout:
            return False, f"De database reageert niet ({type(fout).__name__})."

    async def _check_wom(self) -> tuple[bool | None, str | None]:
        if self._inst is None:
            return None, None
        if self.bot.wom.pauze_resterend:
            # De client wacht na een limiet of storing; dan sturen we niets en tellen we niets.
            # Na de pauze laat de volgende controle zien of WOM echt plat ligt.
            return None, None
        try:
            leden = await self.bot.wom.groepsleden(self._inst.wom_group_id)
        except WomFout as fout:
            return False, f"Wise Old Man reageert niet: {fout}."
        return True, f"Groep bereikbaar, {len(leden)} leden."

    def _check_gemini(self) -> tuple[bool | None, str | None]:
        """Passief: we kijken alleen naar de echte aanroepen sinds de vorige ronde (kost geen budget)."""
        g = self.bot.gemini
        if not g.actief:
            return None, "Geen sleutel ingesteld: de bot gebruikt vaste teksten."
        vorige_gelukt, vorige_mislukt = self._gemini_stand
        self._gemini_stand = (g.gelukt, g.mislukt)
        nieuw_gelukt, nieuw_mislukt = g.gelukt - vorige_gelukt, g.mislukt - vorige_mislukt
        if nieuw_gelukt:
            return True, "Laatste aanroepen gelukt."
        if nieuw_mislukt:
            return False, f"AI-teksten lukken niet: {g.laatste_fout}. De bot gebruikt zolang de vaste teksten."
        return None, None

    async def _check_dashboard(self, nu: datetime) -> tuple[bool, str | None]:
        fouten = await self.bot.repo.dashboard_fouten_sinds(nu - DASHBOARD_VENSTER)
        if se.dashboard_gelukt(len(fouten)):
            return True, None
        laatste = str(fouten[0].get("bericht") or "")[:300]
        return False, f"{len(fouten)} fouten in het dashboard in het afgelopen kwartier. Laatste: {laatste}"

    # ------------------------------------------------------------------ Discord
    async def _dm_storing(self, tekst: str) -> None:
        """Dezelfde storingsmelding als DM aan wie dat in het dashboard koos (ook in testmodus)."""
        if self._inst is None or not self._inst.storing_dm:
            return
        try:
            gebruiker = await self.bot.fetch_user(self._inst.storing_dm)
            await gebruiker.send(tekst[:2000], allowed_mentions=discord.AllowedMentions.none())
        except Exception as fout:
            log.warning("Storings-DM versturen mislukt: %s", fout)

    async def _voer_uit(self, s: se.KoppelingStaat, actie: se.Actie) -> se.KoppelingStaat:
        if actie is se.Actie.GEEN:
            return s
        niveau = "info" if actie is se.Actie.HERSTEL else "fout"
        tekst = se.hersteld_tekst(s) if actie is se.Actie.HERSTEL else se.storing_tekst(s)
        await self.bot.repo.log(tekst.replace("**", ""), niveau)
        if actie is se.Actie.MELD:
            if self._inst is None:  # nog nooit instellingen gelezen: geen kanaal bekend
                return s
            bericht = await self.bot.stuur("bot_logs", tekst, instellingen=self._inst)
            if bericht is not None:
                await self._dm_storing(tekst)
            if bericht is None:
                return s
            return replace(s, kanaal_id=str(bericht.channel.id), bericht_id=str(bericht.id))
        if await self._bewerk(s, tekst) or actie is se.Actie.HERSTEL:
            return s
        # Bericht weg (verwijderd of kanaal onbereikbaar) terwijl het weer misgaat: nieuw bericht.
        return await self._voer_uit(replace(s, kanaal_id=None, bericht_id=None), se.Actie.MELD)

    async def _bewerk(self, s: se.KoppelingStaat, tekst: str) -> bool:
        if not (s.kanaal_id and s.bericht_id):
            return False
        kanaal = self.bot.get_channel(int(s.kanaal_id))
        if not isinstance(kanaal, discord.abc.Messageable):
            return False
        try:
            await kanaal.get_partial_message(int(s.bericht_id)).edit(content=tekst)
            return True
        except discord.HTTPException as fout:
            log.warning("Storingsbericht bijwerken mislukt: %s", fout)
            return False


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Bewaking(bot))
