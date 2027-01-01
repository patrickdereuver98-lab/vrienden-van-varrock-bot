"""Drop-events in Discord (bv. het Barrows-event): screenshots inleveren binnen een tijdvak.

Zo min mogelijk berichten (les 19). Per event plaatst de bot alleen:
1. het startbericht met het wachtwoord (in het eventkanaal, op de starttijd),
2. het eisenbericht met de live stand in het inleverkanaal (één bericht dat steeds wordt bewerkt
   en aan het eind de eindstand wordt) en
3. de uitslag met de prijzen (zodra inleveren dicht is en staff alles heeft nagekeken).
Onder elke screenshot alleen een reactie (✅ 🔎 ❌ ♻️ ⏰), plus een korte reden bij ❌ en bij 🔎
(daar met de staffrol erbij).
Rekenwerk en controles: `services/drop_event_engine.py`. Beheer: dashboard > Events.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

import discord
from discord.ext import commands, tasks

from src.bot.commando import is_staff
from src.bot.herstel import WACHT, Onbekend, geef_op, zoek_bericht
from src.bot.vvv_bot import VvvBot, embed
from src.services.bingo_service import MAX_BESTAND, TOEGESTANE_TYPES
from src.services.dink import DinkDrop, haal_plaatje, lees_dink
from src.services.drop_event_engine import (
    AFGEKEURD,
    GOEDGEKEURD,
    TWIJFEL,
    DropRegels,
    SpelerStand,
    Uitslag,
    agenda_omschrijving,
    bereken_uitslag,
    einde_tekst,
    gp_tekst,
    herinnering_tekst,
    inlever_einde,
    inleveren_open,
    live_json,
    na_vinkje,
    prijzen_regels,
    stand_regels,
    stand_sleutel,
    tekst_waarden,
    uitslag_json,
)
from src.services.drop_event_service import DINK, OPEN, DropEventService, regels_van
from src.services.event_engine import met_ping
from src.services.ge_prijzen import haal_waarden
from src.services.instellingen import Instellingen
from src.services.osrs import normaliseer_rsn
from src.services.teksten import vul_in
from src.services.wiki_iconen import WikiIconen

log = logging.getLogger(__name__)

GEEN_MENTIONS = discord.AllowedMentions.none()
REACTIE = {GOEDGEKEURD: "✅", TWIJFEL: "🔎", AFGEKEURD: "❌", "dubbel": "♻️", "dicht": "⏰"}
PRIJZEN_OPNIEUW = timedelta(minutes=10)


def _tijd(waarde: Any) -> datetime:
    return datetime.fromisoformat(str(waarde).replace("Z", "+00:00"))


MAX_BIJLAGEN = 4
ERNST = ("⚠️", REACTIE[AFGEKEURD], REACTIE[TWIJFEL], REACTIE["dubbel"], REACTIE[GOEDGEKEURD])


def _afbeeldingen(bericht: discord.Message) -> list[discord.Attachment]:
    """Alle bruikbare screenshots in een bericht (bv. kist én clanchat), max. 4."""
    uit = []
    for a in bericht.attachments:
        mime = (a.content_type or "").split(";")[0]
        if mime in TOEGESTANE_TYPES and a.size <= MAX_BESTAND:
            uit.append(a)
    return uit[:MAX_BIJLAGEN]


def _inzendingen(bericht: discord.Message, regels: DropRegels) -> list[discord.Attachment | DinkDrop]:
    """Wat er in dit bericht te beoordelen valt. Van webhooks alleen Dink, en alleen als het event dat toestaat."""
    if not bericht.author.bot:
        return list(_afbeeldingen(bericht))
    if not regels.dink or not bericht.webhook_id:
        return []
    drop = lees_dink([e.to_dict() for e in bericht.embeds], regels.items)
    return [drop] if drop else []


class DropEvents(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self.service = DropEventService(bot.repo, bot.gemini, WikiIconen(bot.config.wom_user_agent))
        self._slot = asyncio.Lock()
        self._stand_slot = asyncio.Lock()  # ronde en screenshot niet tegelijk een standbericht laten plaatsen
        self._sleutels: dict[str, str] = {}  # event-ID → laatst getoonde stand (alleen bewerken bij verandering)
        self._prijzen_geprobeerd: dict[str, datetime] = {}
        self._agenda_mislukt: set[str] = set()
        self._start_gecontroleerd: dict[str, str] = {}  # event-ID → tekst die nu in het startbericht staat
        self._agenda_gezien: dict[str, str] = {}  # event-ID → wat er nu in de Discord-agenda staat
        self._behandeld: set[int] = set()  # Discord-bericht-ID's die deze sessie al zijn opgepakt
        self._ingehaald: set[str] = set()  # events waarvoor de kanaalgeschiedenis al is nagelopen (na herstart)
        self._eindcheck: set[str] = set()  # events die vlak voor de uitslag nog een keer zijn nagelopen
        self._ai_op_gemeld: set[str] = set()  # events waarbij staff al weet dat de AI vandaag niet meer meekijkt
        self._bezig: dict[str, int] = {}  # event-ID → screenshots in de wachtrij (uitslag wacht daarop)
        self.ronde.start()

    def cog_unload(self) -> None:
        self.ronde.cancel()

    # ------------------------------------------------------------------ kanalen
    def _inleverkanaal(self, event: dict, inst: Instellingen) -> int | None:
        """In testmodus gaat alles naar het testkanaal, net als de andere meldingen."""
        if inst.test_mode and inst.kanalen.get("test"):
            return inst.kanalen.get("test")
        return int(event["inlever_kanaal_id"]) if str(event.get("inlever_kanaal_id") or "").isdigit() else None

    async def _event_voor_kanaal(self, kanaal_id: int, inst: Instellingen) -> dict | None:
        """Het drop-event dat in dit kanaal screenshots ontvangt: bij voorkeur een dat nu open is."""
        nu = datetime.now(timezone.utc)
        hier = [r for r in await self.bot.repo.open_drop_events() if self._inleverkanaal(r, inst) == kanaal_id]
        open_ = [r for r in hier if inleveren_open(nu, _tijd(r["starts_at"]), _tijd(r["ends_at"]), regels_van(r))]
        return (open_ or hier or [None])[0]

    # ------------------------------------------------------------------ screenshots
    @commands.Cog.listener()
    async def on_message(self, bericht: discord.Message) -> None:
        if bericht.guild is None or not (_afbeeldingen(bericht) if not bericht.author.bot
                                         else bericht.webhook_id and bericht.embeds):
            return
        inst = await self.bot.instellingen()
        if not inst.aan("events"):
            return
        event = await self._event_voor_kanaal(bericht.channel.id, inst)
        if event is None:
            return
        regels = regels_van(event)
        bijlagen = _inzendingen(bericht, regels)
        if not bijlagen:
            return
        nu = datetime.now(timezone.utc)
        start, eind = _tijd(event["starts_at"]), _tijd(event["ends_at"])
        if not inleveren_open(nu, start, eind, regels):
            # Vlak voor de start of na sluiten: laten zien dat het niet telt, zonder extra bericht.
            if start - timedelta(hours=1) <= nu < start or nu >= inlever_einde(eind, regels):
                with contextlib.suppress(discord.HTTPException):
                    await bericht.add_reaction(REACTIE["dicht"])
            return
        await self._behandel(bericht, bijlagen, event, inst)

    @commands.Cog.listener()
    async def on_raw_message_delete(self, payload: discord.RawMessageDeleteEvent) -> None:
        """Screenshot uit het kanaal verwijderd = inzending weg (dubbel gepost of verbeterd opnieuw geplaatst).

        Ook de antwoorden van de bot op dat bericht gaan weg; de live stand volgt in de volgende ronde."""
        if payload.guild_id is None or payload.message_id in self._eigen_berichten(payload):
            return
        try:
            rijen = await self.bot.repo.drop_inzendingen_van_bericht(str(payload.message_id))
            if not rijen or any(r.get("bron") == DINK for r in rijen):
                return  # met het webhookadres kan iedereen een Dink-bericht wissen, dus de inzending blijft staan
            event = await self.bot.repo.event(str(rijen[0]["event_id"]))
            if event is None or event.get("status") not in ("gepland", "actief"):
                return  # na de uitslag blijft alles staan
            weg = await self.bot.repo.verwijder_drop_inzendingen(str(payload.message_id))
        except Exception:
            log.exception("Drop-inzending verwijderen mislukt")
            return
        if not weg:
            return
        self._behandeld.discard(payload.message_id)
        log.info("Drop-inzending(en) verwijderd na weggehaalde screenshot %s: %d", payload.message_id, weg)
        kanaal = await self.bot._kanaal(payload.channel_id)
        if not isinstance(kanaal, discord.TextChannel | discord.Thread) or self.bot.user is None:
            return
        with contextlib.suppress(discord.HTTPException):
            async for m in kanaal.history(after=discord.Object(id=payload.message_id), limit=100):
                if (m.author.id == self.bot.user.id and m.reference
                        and m.reference.message_id == payload.message_id):
                    await m.delete()

    @commands.Cog.listener()
    async def on_raw_reaction_add(self, payload: discord.RawReactionActionEvent) -> None:
        """Staff zet ✅ of ❌ onder een screenshot: dat is het besluit, de 🔎 van de bot gaat weg (Patrick)."""
        emoji = str(payload.emoji)
        if (payload.guild_id is None or emoji not in (REACTIE[GOEDGEKEURD], REACTIE[AFGEKEURD])
                or (self.bot.user and payload.user_id == self.bot.user.id)):
            return
        lid = payload.member
        if lid is None or lid.bot:
            return
        inst = await self.bot.instellingen()
        if not is_staff(lid, inst):
            return
        rijen = [r for r in await self.bot.repo.drop_inzendingen_van_bericht(str(payload.message_id))
                 if r.get("status") in (TWIJFEL, GOEDGEKEURD, AFGEKEURD)]
        if not rijen:
            return
        event = await self.bot.repo.event(str(rijen[0]["event_id"]))
        if event is None or event.get("status") not in ("gepland", "actief"):
            return  # uitslag al gepost of geannuleerd
        goed = emoji == REACTIE[GOEDGEKEURD]
        if goed and any(r.get("bron") == DINK for r in rijen):
            kanaal = await self.bot._kanaal(payload.channel_id)
            if isinstance(kanaal, discord.TextChannel | discord.Thread):
                with contextlib.suppress(discord.HTTPException):
                    await kanaal.get_partial_message(payload.message_id).reply(
                        "🔎 Drops via Dink keur je goed in het dashboard (Events). Daar zie je of hij al is "
                        "ingeleverd.",
                        allowed_mentions=GEEN_MENTIONS, mention_author=False)
            return
        nu = datetime.now(timezone.utc).isoformat()
        door = f"discord:{lid.display_name}"
        keuren, zelfde, in_dashboard = na_vinkje(rijen) if goed else ([], [], False)
        besluiten = [(r, GOEDGEKEURD, f"Goedgekeurd door staff ({lid.display_name}).") for r in keuren]
        besluiten += [(r, AFGEKEURD, "Zelfde drop als op de andere screenshot; telt één keer.") for r in zelfde]
        if not goed:
            besluiten = [(r, AFGEKEURD, f"Afgekeurd door staff ({lid.display_name}).") for r in rijen]
        for r, status, reden in besluiten:
            await self.bot.repo.werk_drop_inzending_bij(str(r["id"]), {
                "status": status, "gemeld": True, "reden": reden, "beoordeeld_door": door, "beoordeeld_op": nu})
        kanaal = await self.bot._kanaal(payload.channel_id)
        if not isinstance(kanaal, discord.TextChannel | discord.Thread) or self.bot.user is None:
            return
        bericht = kanaal.get_partial_message(payload.message_id)
        if not besluiten and not in_dashboard:  # er stond niets meer open
            if any(r.get("status") == AFGEKEURD for r in rijen):
                with contextlib.suppress(discord.HTTPException):
                    await bericht.reply("Hier is al een screenshot goedgekeurd. Moet de afgekeurde ook tellen, keur "
                                        "die dan goed in het dashboard (Events).", allowed_mentions=GEEN_MENTIONS,
                                        mention_author=False)
            return
        with contextlib.suppress(discord.HTTPException):
            if in_dashboard:
                await bericht.reply("🔎 Van een screenshot hier is niet duidelijk welk item telt. Kies het item in "
                                    "het dashboard (Events) en keur daar goed.", allowed_mentions=GEEN_MENTIONS,
                                    mention_author=False)
            elif zelfde:
                await bericht.reply("Hetzelfde item staat op twee screenshots; dat telt één keer. Waren het twee "
                                    "drops, keur de tweede dan goed in het dashboard (Events).",
                                    allowed_mentions=GEEN_MENTIONS, mention_author=False)
            if not in_dashboard:  # anders blijft 🔎 staan tot staff in het dashboard kiest
                for oud in (REACTIE[TWIJFEL], REACTIE[GOEDGEKEURD], REACTIE[AFGEKEURD]):
                    await bericht.remove_reaction(oud, self.bot.user)
        if not besluiten:
            return
        await self.bot.repo.log(f"Drop-screenshot {'goedgekeurd' if goed else 'afgekeurd'} via Discord door "
                                f"{lid.display_name}")
        await self._werk_stand_bij(event, inst)

    def _eigen_berichten(self, payload: discord.RawMessageDeleteEvent) -> set[int]:
        """Berichten van de bot zelf hoeven niet opgezocht te worden (alleen bekend als ze in de cache staan)."""
        m = payload.cached_message
        return {payload.message_id} if m is not None and m.author.bot and not m.webhook_id else set()

    async def _behandel(self, bericht: discord.Message, bijlagen: list[discord.Attachment | DinkDrop], event: dict,
                        inst: Instellingen) -> None:
        if bericht.id in self._behandeld:  # on_message en het inhalen na een herstart niet allebei
            return
        self._behandeld.add(bericht.id)
        with contextlib.suppress(discord.HTTPException):
            await bericht.add_reaction("⏳")
        event_id = str(event["id"])
        self._bezig[event_id] = self._bezig.get(event_id, 0) + 1
        reacties: set[str] = set()
        try:
            for bijlage in bijlagen:
                reacties.add(await self._verwerk_bijlage(bericht, bijlage, event, inst))
        finally:
            self._bezig[event_id] -= 1
        if "⚠️" in reacties:
            self._behandeld.discard(bericht.id)  # staat hij niet in de database, dan volgt vóór de uitslag een kans
        with contextlib.suppress(discord.HTTPException):
            if self.bot.user:
                await bericht.remove_reaction("⏳", self.bot.user)
            # Eén reactie per bericht: de ernstigste uitkomst (bij meerdere screenshots).
            await bericht.add_reaction(min(reacties, key=lambda r: ERNST.index(r) if r in ERNST else 0))

    async def _verwerk_dink(self, bericht: discord.Message, drop: DinkDrop, event: dict) -> str:
        """Alleen een reactie: Dink stuurt bij elke drop iets, dus geen antwoorden en geen tags."""
        try:
            uitkomst = await self.service.verwerk_dink(
                event, drop, lambda: haal_plaatje(drop.plaatje, TOEGESTANE_TYPES, MAX_BESTAND),
                channel_id=str(bericht.channel.id), message_id=str(bericht.id), geplaatst_op=bericht.created_at)
        except Exception as fout:
            log.warning("Dink-drop niet verwerkt: %s", fout)
            await self.bot.repo.log(f"⚠️ Drop via Dink van {drop.rsn} niet verwerkt. Vraag om de screenshot.",
                                    "waarschuwing")
            return "⚠️"
        return REACTIE["dicht"] if uitkomst.soort == "vol" else REACTIE.get(uitkomst.soort, REACTIE[TWIJFEL])

    async def _verwerk_bijlage(self, bericht: discord.Message, bijlage: discord.Attachment | DinkDrop, event: dict,
                               inst: Instellingen) -> str:
        try:
            async with self._slot:
                # Vers ophalen: na het wachten op het slot kan de uitslag al gepost of het event geannuleerd zijn.
                vers = await self.bot.repo.event(str(event["id"])) or event
                if vers.get("status") not in ("gepland", "actief"):
                    return REACTIE["dicht"]
                if isinstance(bijlage, DinkDrop):
                    return await self._verwerk_dink(bericht, bijlage, vers)
                uitkomst = await self.service.verwerk(
                    vers, data=await bijlage.read(), mime=(bijlage.content_type or "image/png").split(";")[0],
                    discord_id=str(bericht.author.id), naam=bericht.author.display_name,
                    channel_id=str(bericht.channel.id), message_id=str(bericht.id),
                    geplaatst_op=bericht.created_at, tijdzone=inst.timezone)
            if uitkomst.soort == AFGEKEURD:
                await bericht.reply(f"❌ Telt niet: {uitkomst.reden}", allowed_mentions=GEEN_MENTIONS,
                                    mention_author=False)
            if uitkomst.soort == TWIJFEL and uitkomst.ai_op and str(event["id"]) in self._ai_op_gemeld:
                return REACTIE[TWIJFEL]  # niet bij elke volgende screenshot opnieuw staff taggen
            if uitkomst.soort == TWIJFEL:
                if uitkomst.ai_op:
                    self._ai_op_gemeld.add(str(event["id"]))
                    uitkomst = replace(uitkomst, reden=uitkomst.reden + " Dat geldt ook voor de volgende "
                                       "screenshots: kies het item in het dashboard (Events).")
                # Patrick (2026-12-19): bij 🔎 staff erbij halen, met de reden van de twijfel.
                rol_id = inst.staff_role_id or inst.event_staff_vanaf_rol
                rol = f"<@&{rol_id}> " if rol_id and not inst.test_mode else "Staff, "
                await bericht.reply(f"🔎 {rol}kijk even mee: {uitkomst.reden}"[:1900],
                                    allowed_mentions=discord.AllowedMentions(users=False, roles=True, everyone=False),
                                    mention_author=False)
            if uitkomst.soort == GOEDGEKEURD:
                try:
                    await self._werk_stand_bij(vers, inst)
                except Exception:  # de stand is bijzaak; de ronde probeert het zo opnieuw
                    log.exception("Drop-stand bijwerken na screenshot mislukt")
            return REACTIE.get(uitkomst.soort, REACTIE[TWIJFEL])
        except Exception:
            log.exception("Drop-screenshot verwerken mislukt")
            with contextlib.suppress(discord.HTTPException):
                await bericht.reply("⚠️ Er ging iets mis bij het verwerken. Staff kijkt ernaar in het dashboard.",
                                    allowed_mentions=GEEN_MENTIONS, mention_author=False)
            return "⚠️"

    # ------------------------------------------------------------------ berichten
    def _waarden(self, event: dict, regels: DropRegels, inst: Instellingen) -> dict[str, str]:
        return tekst_waarden(event["title"], _tijd(event["starts_at"]), _tijd(event["ends_at"]), regels,
                             str(event.get("wachtwoord") or ""), self._inleverkanaal(event, inst), inst.timezone)

    def _stand_embed(self, event: dict, regels: DropRegels, spelers: list[SpelerStand], inst: Instellingen,
                     nu: datetime, open_: int, eind: bool) -> discord.Embed:
        totaal = sum(s.items for s in spelers)
        titel = f"🏁 Eindstand {event['title']}" if eind else f"📊 Live stand {event['title']}"
        e = embed(titel, stand_regels(spelers))
        pot = f"{gp_tekst(regels.pot_gp)} over {totaal} item{'s' if totaal != 1 else ''}"
        if regels.hoofdprijs_gp:
            pot += f" · hoofdprijs {gp_tekst(regels.hoofdprijs_gp)}"
        if regels.pot_gp or regels.hoofdprijs_gp:
            e.add_field(name="💰 Prijzenpot", value=pot, inline=False)
        tot = inlever_einde(_tijd(event["ends_at"]), regels).astimezone(ZoneInfo(inst.timezone))
        if eind:
            voet = "Afgelopen. Bedankt voor het meedoen!"
        elif nu >= inlever_einde(_tijd(event["ends_at"]), regels):
            voet = f"Inleveren is dicht. Staff kijkt nog {open_} screenshot(s) na; daarna volgt de uitslag."
        else:
            voet = f"Inleveren kan tot {tot:%H:%M}. Waarde = GE-prijs bij de start."
        if any(s.zonder_prijs for s in spelers):
            voet += " * = waarde onbekend."
        e.set_footer(text=voet)
        return e

    async def _bewerk(self, kanaal_id: int | str | None, bericht_id: str | None, **velden: Any) -> bool | None:
        """True = bewerkt, False = bericht bestaat niet (meer), None = andere fout (volgende ronde opnieuw)."""
        if not kanaal_id or not bericht_id:
            return False
        kanaal = await self.bot._kanaal(int(kanaal_id))
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            return None
        try:
            await kanaal.get_partial_message(int(bericht_id)).edit(**velden)
            return True
        except discord.NotFound:
            return False
        except discord.HTTPException as fout:
            log.warning("Stand-bericht bewerken mislukt: %s", fout)
            return None

    async def _werk_stand_bij(self, event: dict, inst: Instellingen, eind: bool = False,
                              uitslag: Uitslag | None = None) -> None:
        """Het eisen/stand-bericht bewerken, alleen als er iets veranderde (of aan het eind)."""
        async with self._stand_slot:
            await self._werk_stand_bij_zonder_slot(event, inst, eind, uitslag)

    async def _werk_stand_bij_zonder_slot(self, event: dict, inst: Instellingen, eind: bool,
                                          uitslag: Uitslag | None) -> None:
        rij = await self.bot.repo.event(str(event["id"])) or event
        regels = regels_van(rij)
        spelers, inl, rijen = await self.service.stand(rij)
        if uitslag is not None:
            spelers = list(uitslag.regels)
        nu = datetime.now(timezone.utc)
        open_ = sum(1 for r in rijen if r.get("status") in OPEN)
        dicht = nu >= inlever_einde(_tijd(rij["ends_at"]), regels)
        # Ook na een aanpassing in het dashboard (items, pot, tekst, tijden) moet het bericht opnieuw.
        aangepast = hash(tuple(str(rij.get(k)) for k in ("teksten", "regels", "title", "ends_at", "wachtwoord")))
        sleutel = f"{stand_sleutel(inl)}#{open_ if dicht else ''}#{dicht}#{eind}#{aangepast}"
        if not eind and self._sleutels.get(str(rij["id"])) == sleutel:
            return
        e = self._stand_embed(rij, regels, spelers, inst, nu, open_, eind)
        inhoud = vul_in(str((rij.get("teksten") or {}).get("eisen") or ""), self._waarden(rij, regels, inst)) or None
        gelukt = await self._bewerk(rij.get("stand_kanaal_id"), rij.get("stand_bericht_id"), content=inhoud, embed=e)
        if gelukt is None:
            return  # tijdelijke fout: niet een tweede bericht plaatsen, de ronde probeert het opnieuw
        velden: dict[str, Any] = {"live_stand": live_json(spelers, eind), "stand_bijgewerkt_op": nu.isoformat()}
        if not gelukt and not eind:
            kanaal = await self.bot._kanaal(self._inleverkanaal(rij, inst))
            if kanaal is not None:
                try:
                    bericht = await kanaal.send(content=inhoud, embed=e, allowed_mentions=GEEN_MENTIONS)
                    velden |= {"stand_kanaal_id": str(bericht.channel.id), "stand_bericht_id": str(bericht.id)}
                    with contextlib.suppress(discord.HTTPException):
                        await bericht.pin(reason=f"Eisen en live stand {rij['title']}")
                except discord.HTTPException as fout:
                    log.warning("Eisen/stand-bericht niet geplaatst: %s", fout)
        await self.bot.repo.werk_event_bij(str(rij["id"]), velden)
        self._sleutels[str(rij["id"])] = sleutel

    def _start_tekst(self, event: dict, regels: DropRegels, inst: Instellingen) -> str:
        w = self._waarden(event, regels, inst)
        tekst = vul_in(str((event.get("teksten") or {}).get("start") or ""), w, limiet=2000)
        if not tekst.strip():
            tekst = (f"**{event['title']}** is begonnen! Van **{w['start']} tot {w['einde']}**. "
                     f"Lever je drops in bij {w['kanaal']}. Wachtwoord: **{w['wachtwoord']}**")
        return tekst

    async def _start_bijwerken(self, event: dict, regels: DropRegels, inst: Instellingen) -> None:
        """Wachtwoord, tijd of tekst tijdens het event aangepast in het dashboard: startbericht meebewerken."""
        sleutel = self._start_tekst(event, regels, inst)
        if not inst.test_mode:  # anders haalt het bijwerken de ping weer weg
            sleutel = met_ping(sleutel, str(event.get("ping_rol_id") or ""))
        if self._start_gecontroleerd.get(str(event["id"])) == sleutel:
            return
        kanaal = await self.bot._kanaal(inst.kanaal_voor("events"))
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            return
        try:
            bericht = await kanaal.fetch_message(int(event["announce_message_id"]))
            if bericht.content != sleutel:
                await bericht.edit(content=sleutel)
        except discord.NotFound:
            pass
        except discord.HTTPException as fout:
            log.warning("Startbericht bijwerken mislukt: %s", fout)
            return
        self._start_gecontroleerd[str(event["id"])] = sleutel

    async def _start(self, event: dict, regels: DropRegels, inst: Instellingen) -> None:
        """Startbericht (met wachtwoord) in het eventkanaal; idempotent via claim_melding (les 2)."""
        sleutel = f"drop:{event['id']}:start"
        if not await self.bot.repo.claim_melding("drop_start", sleutel, event_id=event["id"]):
            return
        tekst = self._start_tekst(event, regels, inst)
        bericht = await self.bot.stuur("events", tekst, instellingen=inst,
                                       **({"ping_rol": str(event["ping_rol_id"])} if event.get("ping_rol_id") else {}))
        if bericht is None:
            await self.bot.repo.geef_claim_vrij(sleutel)
            return
        await self.bot.repo.werk_event_bij(str(event["id"]), {"announce_message_id": str(bericht.id),
                                                             "status": "actief"})
        await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)
        await self.bot.repo.log(f"📣 Drop-event gestart: {event['title']}")

    async def _agenda(self, event: dict, regels: DropRegels, inst: Instellingen, nu: datetime) -> None:
        """Discord-agenda-item, één keer, meteen bij het plannen (annuleren ruimt het op via de events-cog)."""
        guild = self.bot.guild()
        start, eind = _tijd(event["starts_at"]), _tijd(event["ends_at"])
        if guild is not None and event.get("discord_event_id"):
            await self._agenda_bijwerken(guild, event, regels, inst)
            return
        if guild is None or str(event["id"]) in self._agenda_mislukt or nu >= start - timedelta(minutes=2):
            return
        try:
            se = await guild.create_scheduled_event(
                name=str(event["title"])[:100],
                description=agenda_omschrijving(self._waarden(event, regels, inst), regels),
                start_time=start, end_time=eind, entity_type=discord.EntityType.external,
                privacy_level=discord.PrivacyLevel.guild_only, location="Old School RuneScape — Clan Events-plugin",
            )
        except discord.HTTPException as fout:
            await self.bot.log_staff(f"⚠️ Discord-agenda-item voor {event['title']} niet aangemaakt: {fout}", inst,
                                     niveau="waarschuwing")
            self._agenda_mislukt.add(str(event["id"]))  # niet elke minuut opnieuw proberen
            return
        event["discord_event_id"] = str(se.id)
        await self.bot.repo.werk_event_bij(str(event["id"]), {"discord_event_id": str(se.id)})
        await self.bot.repo.log(f"📅 Drop-event in de Discord-agenda: {event['title']}")

    async def _agenda_bijwerken(self, guild: discord.Guild, event: dict, regels: DropRegels,
                                inst: Instellingen) -> None:
        """Titel, tijden of tekst aangepast in het dashboard: het agenda-item meebewerken."""
        start, eind = _tijd(event["starts_at"]), _tijd(event["ends_at"])
        naam = str(event["title"])[:100]
        omschrijving = agenda_omschrijving(self._waarden(event, regels, inst), regels)
        sleutel = f"{naam}|{start.isoformat()}|{eind.isoformat()}|{omschrijving}"
        if self._agenda_gezien.get(str(event["id"])) == sleutel:
            return
        try:
            se = await guild.fetch_scheduled_event(int(event["discord_event_id"]))
            velden: dict = {}
            if se.name != naam:
                velden["name"] = naam
            if (se.description or "") != omschrijving:
                velden["description"] = omschrijving
            if se.end_time != eind:
                velden["end_time"] = eind
            # Een begonnen agenda-item laat Discord niet meer verzetten.
            gepland = se.status == discord.EventStatus.scheduled
            if gepland and se.start_time != start and start > datetime.now(timezone.utc):
                velden["start_time"] = start
            if velden:
                await se.edit(**velden)
        except discord.NotFound:
            pass
        except (discord.HTTPException, ValueError) as fout:
            log.warning("Agenda-item van %s bijwerken mislukt: %s", event.get("title"), fout)
        self._agenda_gezien[str(event["id"])] = sleutel  # ook na een fout: niet elke minuut opnieuw

    async def _haal_in(self, event: dict, inst: Instellingen) -> None:
        """Na een herstart (of een reset door staff): screenshots in het kanaal die nog niet in de database
        staan alsnog beoordelen, ook als inleveren intussen dicht is (alleen wat op tijd geplaatst is). Oude
        reacties en antwoorden van de bot op die berichten gaan eerst weg."""
        event_id = str(event["id"])
        kanaal = await self.bot._kanaal(self._inleverkanaal(event, inst) or 0)
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            return
        bekend = {str(r.get("message_id")) for r in await self.bot.repo.drop_inzendingen(event_id)}
        start = _tijd(event["starts_at"])
        regels = regels_van(event)
        dicht = inlever_einde(_tijd(event["ends_at"]), regels)
        te_doen: list[tuple[discord.Message, list[discord.Attachment | DinkDrop]]] = []
        antwoorden: dict[int, list[discord.Message]] = {}
        try:
            async for m in kanaal.history(after=start, before=dicht, oldest_first=True, limit=2000):
                if self.bot.user and m.author.id == self.bot.user.id:
                    if m.reference and m.reference.message_id:
                        antwoorden.setdefault(m.reference.message_id, []).append(m)
                    continue
                bijlagen = _inzendingen(m, regels)
                if bijlagen and str(m.id) not in bekend and m.id not in self._behandeld:
                    te_doen.append((m, bijlagen))
        except discord.Forbidden:  # opnieuw proberen helpt niet, en de uitslag mag er niet op wachten
            log.warning("Gemiste screenshots van %s niet te lezen: geen recht op de berichtgeschiedenis",
                        event.get("title"))
        self._ingehaald.add(event_id)  # pas nu: lukt het ophalen niet, dan volgt een nieuwe poging
        if not te_doen:
            return
        log.info("Drop-event %s: %d screenshot(s) alsnog beoordelen", event.get("title"), len(te_doen))
        for m, bijlagen in te_doen:
            with contextlib.suppress(discord.HTTPException):
                for oud in antwoorden.get(m.id, []):
                    await oud.delete()
                if self.bot.user:
                    for reactie in m.reactions:
                        if reactie.me:
                            await m.remove_reaction(reactie.emoji, self.bot.user)
            await self._behandel(m, bijlagen, event, inst)

    async def _kort_bericht(self, event: dict, soort: str, tekst: str, inst: Instellingen) -> None:
        """Herinnering of eindbericht in het eventkanaal; idempotent (les 2)."""
        sleutel = f"drop:{event['id']}:{soort}"
        if not await self.bot.repo.claim_melding(f"drop_{soort}", sleutel, event_id=event["id"]):
            return
        bericht = await self.bot.stuur("events", tekst, instellingen=inst)
        if bericht is None:
            await self.bot.repo.geef_claim_vrij(sleutel)
            return
        await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)

    async def _prijzen(self, event: dict, regels: DropRegels, nu: datetime) -> None:
        """GE-waarden één keer bij de start vastleggen (zelfde waarden voor live stand en uitslag)."""
        bekend = dict(event.get("item_waarden") or {})
        ontbreekt = [i for i in regels.items if i.lower() not in bekend]
        if not ontbreekt or nu >= _tijd(event["ends_at"]):
            return
        laatst = self._prijzen_geprobeerd.get(str(event["id"]))
        if laatst and nu - laatst < PRIJZEN_OPNIEUW:
            return
        self._prijzen_geprobeerd[str(event["id"])] = nu
        nieuw = await haal_waarden(ontbreekt, self.bot.config.wom_user_agent)
        if nieuw:
            bekend |= nieuw
            await self.bot.repo.werk_event_bij(str(event["id"]), {"item_waarden": bekend})
            event["item_waarden"] = bekend

    async def _meld_staffbesluiten(self, rijen: list[dict]) -> None:
        """Staff keurde in het dashboard goed of af: reactie onder de screenshot aanpassen."""
        for r in rijen:
            if r.get("gemeld") is not False or r.get("status") not in (GOEDGEKEURD, AFGEKEURD):
                continue
            await self.bot.repo.werk_drop_inzending_bij(str(r["id"]), {"gemeld": True})
            if not r.get("channel_id") or not r.get("message_id"):
                continue
            kanaal = await self.bot._kanaal(int(r["channel_id"]))
            if not isinstance(kanaal, discord.TextChannel | discord.Thread):
                continue
            bericht = kanaal.get_partial_message(int(r["message_id"]))
            with contextlib.suppress(discord.HTTPException):
                if self.bot.user:
                    for oud in (REACTIE[TWIJFEL], REACTIE[GOEDGEKEURD], REACTIE[AFGEKEURD]):
                        if oud != REACTIE[r["status"]]:
                            await bericht.remove_reaction(oud, self.bot.user)
                await bericht.add_reaction(REACTIE[r["status"]])
                if r["status"] == AFGEKEURD:
                    await bericht.reply(f"❌ Telt niet: {r.get('reden') or 'afgekeurd door staff.'}",
                                        allowed_mentions=GEEN_MENTIONS, mention_author=False)

    async def _uitslag(self, event: dict, regels: DropRegels, inst: Instellingen) -> None:
        if event.get("status") not in ("gepland", "actief"):
            return  # intussen geannuleerd
        sleutel = f"drop:{event['id']}:uitslag"
        if not await self.bot.repo.claim_melding("drop_uitslag", sleutel, event_id=event["id"]):
            return
        try:
            spelers, _, _ = await self.service.stand(event)
            u = bereken_uitslag(spelers, regels)
            waarden = {str(k): int(v) for k, v in (event.get("item_waarden") or {}).items()}
            e = embed(f"🏆 Uitslag {event['title']}", self._uitslag_intro(u))
            e.add_field(name="Eindstand", value=stand_regels(spelers)[:1024], inline=False)
            met_geld = bool(regels.pot_gp or regels.hoofdprijs_gp)
            if met_geld:
                e.add_field(name="💰 Prijzen", value=prijzen_regels(u, regels)[:1024], inline=False)
            if u.hoofdprijs is not None:
                e.add_field(name="👑 Hoofdprijs", inline=False,
                            value=f"**{u.hoofdprijs.naam}**: {u.hoofdprijs_uitleg}"[:1024])
            if u.zonder_prijs:
                e.set_footer(text="* waarde onbekend: staff controleert een eventueel gelijkspel.")
            await self.bot.repo.werk_event_bij(str(event["id"]), {
                "uitslag": uitslag_json(u, regels, waarden),
                "final_standings": [{"positie": i, "rsn": s.naam, "gained": s.items} for i, s in enumerate(spelers, 1)],
            })
            await self.bot.repo.sla_drop_winnaars_op(str(event["id"]), [
                {"event_id": str(event["id"]), "positie": i, "rsn": s.naam, "rsn_normalized": normaliseer_rsn(s.naam),
                 "gained": s.items,
                 "prijs": gp_tekst(u.prijs_van(s.sleutel, regels.hoofdprijs_gp)) if met_geld else None}
                for i, s in enumerate(spelers, 1)
                # Zonder pot tellen de spelers met de meeste items als winnaar.
                if (u.prijs_van(s.sleutel, regels.hoofdprijs_gp) > 0 if met_geld else s.items == spelers[0].items)
            ])
            await self._werk_stand_bij(event, inst, eind=True, uitslag=u)
        except Exception:
            await self.bot.repo.geef_claim_vrij(sleutel)
            raise
        # Buiten de try: bij een time-out kan het bericht er al staan. Dan kijkt `_herstel_hangende` eerst.
        bericht = await self.bot.stuur("events", None, embed=e, instellingen=inst)
        if bericht is None:
            await self.bot.repo.geef_claim_vrij(sleutel)
            return
        await self.bot.repo.werk_event_bij(str(event["id"]), {"status": "afgelopen"})
        await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)
        with contextlib.suppress(discord.HTTPException):
            kanaal = await self.bot._kanaal(int(event["stand_kanaal_id"])) if event.get("stand_kanaal_id") else None
            if isinstance(kanaal, discord.TextChannel | discord.Thread) and event.get("stand_bericht_id"):
                await kanaal.get_partial_message(int(event["stand_bericht_id"])).unpin()
        await self.bot.repo.log(f"🏆 Uitslag drop-event {event['title']}: {u.totaal_items} items")

    @staticmethod
    def _uitslag_intro(u: Uitslag) -> str:
        if not u.regels:
            return "Er zijn deze keer geen drops ingeleverd. De pot blijft staan voor de volgende keer."
        spelers = len(u.regels)
        return (f"Samen {u.totaal_items} item{'s' if u.totaal_items != 1 else ''} gepakt door {spelers} "
                f"speler{'s' if spelers != 1 else ''}. Bedankt allemaal!")

    # ------------------------------------------------------------------ ronde
    @tasks.loop(minutes=1)
    async def ronde(self) -> None:
        try:
            inst = await self.bot.instellingen()
            if not inst.aan("events"):
                return
            nu = datetime.now(timezone.utc)
            rijen = await self.bot.repo.open_drop_events()
            await self._herstel_hangende(rijen, inst, nu)
            for event in rijen:
                try:
                    await self._verwerk(event, inst, nu)
                except Exception:
                    log.exception("Drop-event %s verwerken mislukt", event.get("title"))
        except Exception:
            log.exception("Drop-event-ronde mislukt")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    async def _herstel_hangende(self, rijen: list[dict], inst: Instellingen, nu: datetime) -> None:
        """Zelfde herstel als bij BOTW/SOTW: eerst kijken of het bericht er al staat, dan pas opnieuw plaatsen."""
        per_id = {str(r["id"]): r for r in rijen}
        soorten = ("start", "herinnering", "einde", "uitslag")
        for claim in await self.bot.repo.hangende_claims([f"drop_{s}" for s in soorten], nu, WACHT, dagen=30):
            event = per_id.get(str(claim.get("event_id")))
            if event is None:
                continue
            soort = claim["dedupe_key"].rsplit(":", 1)[-1]
            zoek = f"Uitslag {event['title']}" if soort == "uitslag" else self._zoektekst(event, soort, inst)
            try:
                bericht = await zoek_bericht(self.bot, inst.kanaal_voor("events"), _tijd(claim["created_at"]), [zoek],
                                             [str(event.get("stand_bericht_id"))])
            except Onbekend as reden:
                if soort == "uitslag":  # anders blijft het event voorgoed open staan
                    await self.bot.repo.werk_event_bij(str(event["id"]), {"status": "afgelopen"})
                    event["status"] = "afgelopen"
                await geef_op(self.bot, claim, f"Melding ({soort}) van {event['title']}", reden)
                continue
            except discord.HTTPException as fout:
                log.warning("Hangende melding %s niet nagekeken: %s", claim["dedupe_key"], fout)
                continue
            if bericht is None:
                await self.bot.repo.geef_claim_vrij(claim["dedupe_key"])
                continue
            if soort == "start":
                velden = {"announce_message_id": str(bericht.id), "status": "actief"}
                await self.bot.repo.werk_event_bij(str(event["id"]), velden)
                event.update(velden)
            elif soort == "uitslag":
                await self.bot.repo.werk_event_bij(str(event["id"]), {"status": "afgelopen"})
                event["status"] = "afgelopen"
            await self.bot.repo.bevestig_melding(claim["dedupe_key"], bericht.channel.id, bericht.id)

    def _zoektekst(self, event: dict, soort: str, inst: Instellingen) -> str:
        """Een herkenbaar stuk van het bericht. Bij de herinnering staat het aantal minuten vooraan: dat wisselt."""
        regels = regels_van(event)
        if soort == "start":
            return self._start_tekst(event, regels, inst).strip()[:60]
        if soort == "einde":
            return einde_tekst(self._waarden(event, regels, inst), regels.marge_minuten).strip()[:60]
        return str(event["title"])

    async def _verwerk(self, event: dict, inst: Instellingen, nu: datetime) -> None:
        regels = regels_van(event)
        start, eind = _tijd(event["starts_at"]), _tijd(event["ends_at"])
        await self._agenda(event, regels, inst, nu)
        if nu < start:
            over = round((start - nu).total_seconds() / 60)
            if 10 <= over <= inst.reminder_minutes:  # te laat (bv. na een herstart) = geen herinnering meer
                minuten = inst.reminder_minutes if over >= inst.reminder_minutes - 2 else over
                await self._kort_bericht(event, "herinnering", herinnering_tekst(
                    self._waarden(event, regels, inst), minuten), inst)
            return
        await self._prijzen(event, regels, nu)
        if nu < eind and not event.get("announce_message_id"):
            await self._start(event, regels, inst)
        rijen = await self.bot.repo.drop_inzendingen(str(event["id"]))
        await self.service.ruim_hangende_op(rijen, nu)
        await self._meld_staffbesluiten(rijen)
        if event.get("status") == "gepland":
            await self.bot.repo.werk_event_bij(str(event["id"]), {"status": "actief"})
        await self._werk_stand_bij(event, inst)
        if str(event["id"]) not in self._ingehaald:
            await self._haal_in(event, inst)
            rijen = await self.bot.repo.drop_inzendingen(str(event["id"]))  # anders volgt de uitslag te vroeg
        if (nu < eind and not inst.test_mode and str(event.get("announce_message_id") or "").isdigit()):
            await self._start_bijwerken(event, regels, inst)
        if nu >= eind and event.get("announce_message_id"):
            await self._kort_bericht(event, "einde", einde_tekst(self._waarden(event, regels, inst),
                                                                 regels.marge_minuten), inst)
        klaar = nu >= inlever_einde(eind, regels) + timedelta(minutes=1)
        if klaar and str(event["id"]) not in self._eindcheck and not self._bezig.get(str(event["id"])):
            # Laatste kans voor screenshots die door een hapering nooit in de database kwamen.
            await self._haal_in(event, inst)
            self._eindcheck.add(str(event["id"]))
            rijen = await self.bot.repo.drop_inzendingen(str(event["id"]))
        if klaar and not self._bezig.get(str(event["id"])) and not any(r.get("status") in OPEN for r in rijen):
            await self._uitslag(await self.bot.repo.event(str(event["id"])) or event, regels, inst)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(DropEvents(bot))
