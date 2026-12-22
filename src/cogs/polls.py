"""Polls, stemevents en berichten uit templates.

- `/poll Vraag | optie | optie` plaatst direct een poll in het huidige kanaal.
- Vanuit het dashboard (Berichten & polls) komt een opdracht binnen via de takenwachtrij;
  deze cog plaatst het bericht, zet de reacties alvast klaar en telt later de stemmen.
- Bij een stemevent zet de bot op verzoek de uitslag onder het eigen bericht (bewerken, geen nieuw bericht).
- Elke 6 uur bewaart de bot de eigen emoji van zijn servers (`server_emojis`), zodat het dashboard
  `:wintertodt:` kan omzetten naar een emoji die de bot echt kan gebruiken.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

import discord
from discord.ext import commands, tasks

from src.bot.commando import staff
from src.bot.vvv_bot import VvvBot
from src.services.instellingen import Instellingen
from src.services.polls import (
    PollFout,
    bepaal_uitslag,
    emoji_sleutel,
    met_uitslag,
    opties_uit,
    parse_poll,
    poll_tekst,
    tel_stemmen,
    uitslag_regel,
)

log = logging.getLogger(__name__)


async def zet_reacties(bericht: discord.Message, reacties: list[str]) -> list[str]:
    """Zet de reacties in volgorde onder het bericht. Geeft de emoji's terug die niet lukten
    (bijv. een eigen emoji uit een server waar de bot niet in zit)."""
    mislukt: list[str] = []
    for r in reacties:
        try:
            await bericht.add_reaction(discord.PartialEmoji.from_str(r))
        except (discord.HTTPException, ValueError) as fout:
            log.warning("Reactie %s niet gelukt: %s", r, fout)
            mislukt.append(r)
    return mislukt


def _mislukt_tekst(mislukt: list[str]) -> str:
    if not mislukt:
        return ""
    return (f" {len(mislukt)} reactie(s) lukten niet ({' '.join(mislukt)}): "
            "eigen emoji werken alleen uit een server waar de bot in zit.")


class Polls(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self.emoji_ronde.start()

    def cog_unload(self) -> None:
        self.emoji_ronde.cancel()

    # ------------------------------------------------------------------ server-lijsten voor het dashboard
    @tasks.loop(hours=6)
    async def emoji_ronde(self) -> None:
        await self.ververs_serverlijsten()

    async def ververs_serverlijsten(self) -> str:
        """Eigen emoji, rollen en tekstkanalen in `bot_settings`, zodat het dashboard op naam kan kiezen.

        Draait bij het opstarten, elke 6 uur en op verzoek uit het dashboard (taak `server_lijsten`)."""
        emojis = sorted({str(e) for g in self.bot.guilds for e in g.emojis if e.available},
                        key=lambda e: e.lower())
        self.bot.gemini.server_emojis = emojis  # zodat AI-teksten alleen echte server-emoji bevatten
        try:
            await self.bot.repo.zet_instelling("server_emojis", emojis[:2000])
        except Exception:  # noqa: BLE001 - niet kritiek, volgende ronde opnieuw
            log.warning("Server-emoji opslaan mislukt", exc_info=True)
        guild = self.bot.guild()
        if guild is None:
            return f"{len(emojis)} emoji bijgewerkt; de clanserver is niet gevonden."
        # Rollen hoogste eerst: het dashboard kiest daaruit "staff vanaf rol", rank- en teamrollen.
        rollen = [{"id": str(r.id), "naam": r.name, "positie": r.position}
                  for r in sorted(guild.roles, key=lambda r: -r.position) if not r.is_default() and not r.managed]
        # Tekstkanalen in de volgorde van Discord, met hun categorie. Sinds 16-11-2026 geeft Discord
        # kanalen zonder 'Kanalen bekijken' voor de bot als "___hidden___": die laten we weg en tellen we.
        zichtbaar = [k for k in guild.text_channels if guild.me is None or k.permissions_for(guild.me).view_channel]
        verborgen = len(guild.text_channels) - len(zichtbaar)

        def categorie(k: discord.TextChannel) -> str:
            c = k.category
            return c.name if c and (guild.me is None or c.permissions_for(guild.me).view_channel) else ""

        kanalen = [{"id": str(k.id), "naam": k.name, "categorie": categorie(k), "positie": i}
                   for i, k in enumerate(sorted(zichtbaar,
                                                key=lambda k: ((k.category.position if k.category else -1),
                                                               k.position)))]
        for sleutel, waarde, limiet in (("server_rollen", rollen, 250), ("server_kanalen", kanalen, 500),
                                        ("server_kanalen_verborgen", verborgen, None)):
            try:
                await self.bot.repo.zet_instelling(sleutel, waarde[:limiet] if limiet else waarde)
            except Exception:  # noqa: BLE001
                log.warning("%s opslaan mislukt", sleutel, exc_info=True)
        extra = f" {verborgen} kanalen kan de bot niet zien (geef hem daar 'Kanalen bekijken')." if verborgen else ""
        return f"{len(kanalen)} kanalen, {len(rollen)} rollen en {len(emojis)} emoji bijgewerkt.{extra}"

    @emoji_ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    # ------------------------------------------------------------------ vanuit het dashboard
    async def plaats(self, bericht_id: str, inst: Instellingen) -> str:
        rij = await self.bot.repo.verzonden_bericht(bericht_id)
        if rij is None:
            raise RuntimeError("bericht niet gevonden")
        if rij.get("message_id"):
            return "Dit bericht was al geplaatst."
        bericht = await self.bot.stuur(rij.get("kanaal") or "events", rij["inhoud"], instellingen=inst)
        if bericht is None:
            raise RuntimeError(f"geen kanaal ingesteld voor #{rij.get('kanaal')} (in testmodus: #test)")
        await self.bot.repo.werk_verzonden_bericht_bij(
            bericht_id, {"channel_id": str(bericht.channel.id), "message_id": str(bericht.id)})
        mislukt = await zet_reacties(bericht, rij.get("reacties") or [])
        return f"Geplaatst in #{getattr(bericht.channel, 'name', rij.get('kanaal'))}.{_mislukt_tekst(mislukt)}"

    async def tel(self, bericht_id: str) -> str:
        rij = await self.bot.repo.verzonden_bericht(bericht_id)
        if rij is None or not rij.get("message_id"):
            raise RuntimeError("dit bericht is (nog) niet geplaatst")
        kanaal = self.bot.get_channel(int(rij["channel_id"])) or await self.bot.fetch_channel(int(rij["channel_id"]))
        try:
            bericht = await kanaal.fetch_message(int(rij["message_id"]))
        except discord.NotFound as fout:
            # Zonder bericht valt er niets meer te tellen: sluiten, anders blijft hij openstaan.
            await self.bot.repo.werk_verzonden_bericht_bij(
                bericht_id, {"afgesloten_op": datetime.now(timezone.utc).isoformat()})
            raise RuntimeError("het bericht is verwijderd in Discord; de stemming is nu afgesloten") from fout
        reacties = rij.get("reacties") or []
        sleutels = {emoji_sleutel(r): r for r in reacties}
        tellingen: dict[str, int] = {}
        van_bot: set[str] = set()
        for reactie in bericht.reactions:
            r = sleutels.get(emoji_sleutel(str(reactie.emoji)))
            if r is None:
                continue
            tellingen[r] = reactie.count
            if reactie.me:
                van_bot.add(r)
        stemmen = tel_stemmen(reacties, tellingen, van_bot)
        await self.bot.repo.werk_verzonden_bericht_bij(
            bericht_id, {"stemmen": stemmen, "geteld_op": datetime.now(timezone.utc).isoformat()})
        totaal = sum(stemmen.values())
        if not totaal:
            return "Nog geen stemmen."
        hoogste = max(stemmen.values())
        winnaars = [r for r, n in stemmen.items() if n == hoogste]
        return f"{totaal} stem(men). Meeste stemmen ({hoogste}): {' '.join(winnaars)}"

    async def uitslag(self, bericht_id: str) -> str:
        """Tel de stemmen en zet de uitslag onder het stembericht zelf (geen extra bericht)."""
        await self.tel(bericht_id)
        rij = await self.bot.repo.verzonden_bericht(bericht_id)
        if rij is None:
            raise RuntimeError("bericht niet gevonden")
        opties = opties_uit(rij.get("opties"), rij.get("reacties") or [])
        u = bepaal_uitslag(opties, rij.get("stemmen") or {})
        try:
            nieuw = met_uitslag(rij["inhoud"], uitslag_regel(u))
        except PollFout as fout:
            raise RuntimeError(str(fout)) from fout
        kanaal = self.bot.get_channel(int(rij["channel_id"])) or await self.bot.fetch_channel(int(rij["channel_id"]))
        try:
            bericht = await kanaal.fetch_message(int(rij["message_id"]))
            await bericht.edit(content=nieuw, allowed_mentions=discord.AllowedMentions.none())
        except discord.NotFound as fout:
            raise RuntimeError("het bericht is verwijderd in Discord") from fout
        await self.bot.repo.werk_verzonden_bericht_bij(
            bericht_id, {"inhoud": nieuw, "uitslag_op": datetime.now(timezone.utc).isoformat()})
        namen = ", ".join(o.label or o.emoji for o in u.winnaars)
        return f"Uitslag onder het bericht gezet: {namen} ({u.hoogste} van {u.totaal} stemmen)."

    # ------------------------------------------------------------------ commando
    @commands.hybrid_command(name="poll", description="(Staff) Poll: Vraag | optie | optie")
    @staff
    async def poll(self, ctx: commands.Context, *, tekst: str) -> None:
        """Bijvoorbeeld: /poll Wat doen we zaterdag? | Wintertodt | Tempoross | ⚔️ Barbarian Assault"""
        try:
            vraag, opties = parse_poll(tekst)
        except PollFout as fout:
            await ctx.send(f"⚠️ {fout}", ephemeral=True)
            return
        inhoud = poll_tekst(vraag, opties)
        bericht = await ctx.send(inhoud, allowed_mentions=discord.AllowedMentions.none())
        reacties = [o.emoji for o in opties]
        mislukt = await zet_reacties(bericht, reacties)
        await self.bot.repo.maak_verzonden_bericht({
            "titel": vraag[:120], "soort": "poll", "kanaal": "discord", "inhoud": inhoud, "reacties": reacties,
            "channel_id": str(bericht.channel.id), "message_id": str(bericht.id), "door": str(ctx.author),
        })
        if mislukt:
            await ctx.send(f"⚠️{_mislukt_tekst(mislukt)}", ephemeral=True)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Polls(bot))
