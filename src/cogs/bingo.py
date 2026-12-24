"""PvM-bingo in Discord.

- Leden plaatsen een screenshot van hun drop in het bingokanaal (instelling `channel_bingo`).
  De bot zet ⏳ eronder, laat Gemini de drop herkennen en beslist via de bingo-engine:
  ✅ afgevinkt (met de bijgewerkte kaart als antwoord), 🔎 staff kijkt (dashboard) of ❌.
- Eén live scorebord per bingo in het bingokanaal (vastgepind), dat de bot bewerkt zodra er iets
  wordt af- of uitgevinkt. Is de bingo afgelopen, dan wordt het de eindstand en legt de bot de
  uitslag vast in `bingos.uitslag` (geschiedenis). Geen losse tussenstanden.
- Per team kan de bot eigen kanalen maken (informatie, inleveren, chat en voice), alleen zichtbaar voor
  het team en staff; screenshots in een inleverkanaal tellen voor dat team. Zie `src/bot/teamkanalen.py`.
- `/bingo kaart [team]`, `/bingo stand`, `/bingo geschiedenis` en (staff) `/bingo team <team> <lid>`.
- Vanuit het dashboard komt opdracht `bingo_kaart` binnen (start, goedkeuren, corrigeren).
"""

from __future__ import annotations

import asyncio
import contextlib
import io
import logging
import time
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import discord
from discord.ext import commands, tasks

from src.bot.commando import staff
from src.bot.knoppen import GeenInhoud, Inhoud, stuur_met_delen
from src.bot.teamkanalen import TeamKanalen
from src.bot.vvv_bot import VvvBot, embed
from src.services.bingo_engine import GOEDGEKEURD, TWIJFEL, Team, TegelStand, Vakje, kies_team, team_suggesties
from src.services.bingo_kaart import MiniKaart, teken_overzicht
from src.services.bingo_kanalen import info_tekst, wil_teamkanalen
from src.services.bingo_scorebord import (
    eindstand,
    eindtijd,
    is_verlopen,
    plek_regel,
    recente_afvinkingen,
    scorebord_tekst,
    stand_sleutel,
    uitslag_json,
    winnaar_tekst,
)
from src.services.bingo_service import MAX_BESTAND, TOEGESTANE_TYPES, BingoService, BingoStaat, Uitkomst
from src.services.instellingen import Instellingen
from src.services.wiki_iconen import WikiIconen

log = logging.getLogger(__name__)

GEEN_MENTIONS = discord.AllowedMentions.none()
REACTIE = {GOEDGEKEURD: "✅", TWIJFEL: "🔎", "afgekeurd": "❌", "dubbel": "♻️", "geen_team": "❔",
           "limiet": "⏸️"}


MAX_BIJLAGEN = 4
# Onder een bericht met meer screenshots komt één reactie: die van de uitkomst die de meeste aandacht vraagt.
ERNST = ("⚠️", REACTIE[TWIJFEL], REACTIE[GOEDGEKEURD], REACTIE["geen_team"], REACTIE["limiet"], REACTIE["afgekeurd"],
         REACTIE["dubbel"])


def _afbeeldingen(bericht: discord.Message) -> list[discord.Attachment]:
    """Alle bruikbare screenshots in een bericht, max. 4: wie drie drops tegelijk post, krijgt er drie geteld."""
    uit = []
    for a in bericht.attachments:
        mime = (a.content_type or "").split(";")[0]
        if mime in TOEGESTANE_TYPES and a.size <= MAX_BESTAND:
            uit.append(a)
    return uit[:MAX_BIJLAGEN]


def telt_tekst(vakje: Vakje, item: str | None, stand: TegelStand | None, team: Team, staat: BingoStaat,
               extra: str = "") -> str:
    """'✅ Tegel 5 af' of, bij een tegel die meer nodig heeft, '✅ Black mask telt voor tegel 5 (2/3)'."""
    nummer = f"tegel {vakje.positie + 1}"
    if stand is None or stand.af:
        stand_tekst = staat.voortgang(team.id).tekst()
        return f"✅ **{vakje.naam}** ({nummer}) afgevinkt voor team {team.naam}{extra}. {stand_tekst}"
    return f"✅ **{item or vakje.naam}** telt voor {nummer}, {vakje.naam}: {stand.tekst()} · team {team.naam}{extra}"


def antwoord_tekst(u: Uitkomst, staat: BingoStaat) -> str:
    """Korte reactie onder een screenshot (Patrick leest Discord op mobiel)."""
    if u.soort == GOEDGEKEURD and u.vakje and u.team:
        return telt_tekst(u.vakje, u.item, u.stand, u.team, staat)
    if u.soort == TWIJFEL:
        return f"🔎 Staff kijkt even mee: {u.reden}"
    return f"{REACTIE.get(u.soort, '❌')} {u.reden}"


class Bingo(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self.service = BingoService(bot.repo, bot.gemini, WikiIconen(bot.config.wom_user_agent))
        self._slot = asyncio.Lock()  # één screenshot tegelijk: geen dubbele afvinkingen
        self._teamnamen: list[str] = []
        self._teamnamen_tijd = 0.0
        self._bord_slot = asyncio.Lock()  # nooit twee scoreborden tegelijk plaatsen
        self._sleutels: dict[str, str] = {}  # bingo-id → stand die nu op het scorebord staat
        self.kanalen = TeamKanalen(bot)
        self._inlever: dict[int, str] = {}  # inleverkanaal → team-id van de lopende bingo
        self._behandeld: set[int] = set()  # screenshots die al via on_message binnenkwamen
        self._ingehaald = False  # gemiste screenshots na een herstart bekeken?
        self._info_sleutels: dict[str, str] = {}  # team-id → stand die nu in het infokanaal staat
        self.ververs.start()

    def cog_unload(self) -> None:
        self.ververs.cancel()

    # ------------------------------------------------------------------ hulpjes
    async def _kaartbestand(self, staat: BingoStaat, team: Team) -> discord.File:
        png = await self.service.kaart(staat, team)
        return discord.File(io.BytesIO(png), filename="bingokaart.png")

    async def _antwoord(self, staat: BingoStaat, channel_id: str | None, message_id: str | None, tekst: str,
                        team: Team | None, inst: Instellingen) -> discord.Message | None:
        """Antwoord onder de oorspronkelijke screenshot; lukt dat niet, dan in het inlever- of bingokanaal."""
        bestand = await self._kaartbestand(staat, team) if team else None
        # Telt staff de drop voor een ander team, dan hoort die kaart niet in het kanaal van het eerste team.
        bij_ander_team = team is not None and any(
            t.id != team.id and channel_id and t.kanalen.get("inleveren") == channel_id for t in staat.teams)
        if channel_id and message_id and not bij_ander_team:
            kanaal = await self.bot._kanaal(int(channel_id))
            if isinstance(kanaal, discord.abc.Messageable) and hasattr(kanaal, "get_partial_message"):
                try:
                    return await kanaal.get_partial_message(int(message_id)).reply(
                        tekst, file=bestand, allowed_mentions=GEEN_MENTIONS, mention_author=False)
                except discord.HTTPException:
                    bestand = await self._kaartbestand(staat, team) if team else None  # bestand is al gelezen
        if team and team.kanalen.get("inleveren") and not inst.test_mode:
            kanaal = await self.bot._kanaal(int(team.kanalen["inleveren"]))
            if kanaal is not None:
                return await kanaal.send(tekst, file=bestand, allowed_mentions=GEEN_MENTIONS)
        return await self.bot.stuur("bingo", tekst, instellingen=inst, bestand=bestand)

    # ------------------------------------------------------------------ teamkanalen
    def _onthoud_inleverkanalen(self, staat: BingoStaat | None) -> None:
        self._inlever = {int(t.kanalen["inleveren"]): t.id for t in (staat.teams if staat else [])
                         if t.kanalen.get("inleveren")}

    async def werk_teaminfo_bij(self, staat: BingoStaat, inst: Instellingen) -> set[str]:
        """Houd per team het ene bericht met de kaart in het infokanaal bij (plaatsen, daarna bewerken).

        Geeft de team-ID's terug waarvan het infokanaal nu klopt."""
        if inst.test_mode:
            return set()
        goed: set[str] = set()
        for team in staat.teams:
            sleutel = stand_sleutel([i for i in staat.inzendingen if i.get("team_id") == team.id], [team])
            if team.kanalen.get("info") and self._info_sleutels.get(team.id) != sleutel:
                try:
                    await self._teaminfo(staat, team, sleutel)
                except Exception:  # één team mag de rest niet ophouden; de ronde probeert het opnieuw
                    log.exception("Infokanaal van team %s bijwerken mislukt", team.id)
                    continue
            if team.kanalen.get("info") and self._info_sleutels.get(team.id) == sleutel:
                goed.add(team.id)
        return goed

    async def _teaminfo(self, staat: BingoStaat, team: Team, sleutel: str) -> None:
        async with self.kanalen.slot:
            # Vers: een andere taak kan het bericht net hebben geplaatst of de kanalen hebben verwijderd.
            vers = next((t for t in await self.service.teams(str(staat.bingo["id"])) if t.id == team.id), None)
            kanaal = await self.bot._kanaal(int(vers.kanalen["info"])) if vers and vers.kanalen.get("info") else None
            if vers is None or kanaal is None:
                return
            tekst = info_tekst(str(staat.bingo.get("titel") or "PvM-bingo"), vers, staat.vakjes)
            bestand = await self._kaartbestand(staat, vers)
            if vers.kanalen.get("info_bericht"):
                try:
                    await kanaal.get_partial_message(int(vers.kanalen["info_bericht"])).edit(
                        content=tekst, attachments=[bestand], allowed_mentions=GEEN_MENTIONS)
                    self._info_sleutels[team.id] = sleutel
                    return
                except discord.NotFound:
                    bestand = await self._kaartbestand(staat, vers)  # weggehaald: opnieuw plaatsen
            bericht = await kanaal.send(tekst, file=bestand, allowed_mentions=GEEN_MENTIONS)
            await self.bot.repo.zet_team_kanalen(team.id, {**vers.kanalen, "info_bericht": str(bericht.id)})
            self._info_sleutels[team.id] = sleutel
            with contextlib.suppress(discord.HTTPException):
                await bericht.pin(reason="Bingokaart van het team")

    async def teamkanalen(self, payload: dict, inst: Instellingen) -> str:
        """Opdracht `bingo_kanalen`: maken, bijwerken na een andere indeling, of verwijderen."""
        bingo = await self.bot.repo.bingo(str(payload.get("bingo_id") or ""))
        if bingo is None:
            raise RuntimeError("bingo niet gevonden")
        bingo_id = str(bingo["id"])
        if payload.get("actie") == "verwijder":
            if bingo.get("status") == "actief":
                raise RuntimeError("de bingo loopt nog; stop hem eerst")
            return await self.kanalen.verwijder(bingo_id, self.service.teams)
        try:
            return await self.kanalen.werk_bij(bingo_id, self.service.teams, inst,
                                               alleen_bestaande=payload.get("actie") == "bijwerken")
        finally:  # ook als één team mislukte: de andere teams kunnen meteen verder
            if bingo.get("status") == "actief":
                staat = await self.service.staat(bingo)
                self._onthoud_inleverkanalen(staat)
                await self.werk_teaminfo_bij(staat, inst)

    # ------------------------------------------------------------------ live scorebord
    def _scorebord_inhoud(self, staat: BingoStaat, inst: Instellingen, eind: bool) -> tuple[discord.Embed, bytes]:
        plekken = eindstand(staat.grootte, staat.teams, staat.vakjes, staat.inzendingen)
        recent = recente_afvinkingen(staat.vakjes, staat.teams, staat.inzendingen)
        titel = str(staat.bingo.get("titel") or "PvM-bingo")
        e = embed(f"{'🏁 Eindstand' if eind else '🎯 Live stand'}: {titel}", scorebord_tekst(plekken, recent, eind))
        tijd = datetime.now(timezone.utc).astimezone(ZoneInfo(inst.timezone))
        waar = "in het inleverkanaal van je team" if any(t.kanalen.get("inleveren") for t in staat.teams) else "hier"
        einde = None if eind else eindtijd(staat.bingo)
        tot = f"Tot {einde.astimezone(ZoneInfo(inst.timezone)):%d-%m %H:%M} · " if einde else ""
        e.set_footer(text="Afgelopen" if eind else
                     f"{tot}Bijgewerkt {tijd:%H:%M} · post je drop-screenshot {waar}, de bot vinkt het vakje af")
        e.set_image(url="attachment://bingostand.png")
        png = teken_overzicht(titel, staat.grootte,
                              [MiniKaart(p.team, p.plek, p.af, p.tekst()) for p in plekken],
                              "Eindstand" if eind else f"Live stand · {tijd:%d-%m %H:%M}")
        return e, png

    async def werk_scorebord_bij(self, staat: BingoStaat, inst: Instellingen, eind: bool = False) -> None:
        """Bewerk het ene scorebord-bericht (of plaats het als het er nog niet is).

        Bij `eind` wordt het de eindstand, losgemaakt, en legt de bot de uitslag vast."""
        async with self._bord_slot:
            bingo = await self.bot.repo.bingo(str(staat.bingo["id"])) or staat.bingo  # vers bericht-id
            e, png = self._scorebord_inhoud(staat, inst, eind)
            kanaal_id = inst.kanaal_voor("bingo")
            bericht: discord.Message | None = None
            if bingo.get("stand_bericht_id") and bingo.get("stand_kanaal_id") == str(kanaal_id):
                kanaal = await self.bot._kanaal(kanaal_id)
                if isinstance(kanaal, discord.TextChannel | discord.Thread):
                    try:
                        bericht = await kanaal.get_partial_message(int(bingo["stand_bericht_id"])).edit(
                            content=None, embed=e, attachments=[discord.File(io.BytesIO(png), "bingostand.png")])
                    except (discord.NotFound, discord.Forbidden):
                        bericht = None  # weggehaald of geen toegang meer: dan een nieuw bericht
                    # Andere fouten (429, 5xx) gaan omhoog: de ronde probeert het over een minuut opnieuw,
                    # zonder een tweede scorebord te plaatsen.
            velden: dict = {}
            if bericht is None:
                # Ook bij de eindstand: zonder scorebord om te bewerken is dit het enige uitslagbericht.
                bericht = await self.bot.stuur("bingo", None, embed=e, instellingen=inst,
                                               bestand=discord.File(io.BytesIO(png), "bingostand.png"))
                if bericht is not None:
                    # Meteen bewaren, zodat een latere fout nooit tot een tweede bericht leidt.
                    await self.bot.repo.werk_bingo_bij(str(bingo["id"]), {
                        "stand_kanaal_id": str(bericht.channel.id), "stand_bericht_id": str(bericht.id)})
                    if not eind:
                        with contextlib.suppress(discord.HTTPException):  # geen pinrecht: werkt ook zonder
                            await bericht.pin(reason=f"Live stand {bingo.get('titel')}")
            elif eind:
                with contextlib.suppress(discord.HTTPException):
                    await bericht.unpin(reason=f"{bingo.get('titel')} is afgelopen")
            if eind:
                plekken = eindstand(staat.grootte, staat.teams, staat.vakjes, staat.inzendingen)
                velden["uitslag"] = uitslag_json(plekken)
                if not bingo.get("geeindigd_op"):
                    velden["geeindigd_op"] = datetime.now(timezone.utc).isoformat()
            if velden:
                await self.bot.repo.werk_bingo_bij(str(bingo["id"]), velden)
            self._sleutels[str(bingo["id"])] = stand_sleutel(staat.inzendingen, staat.teams)

    @tasks.loop(minutes=1)
    async def ververs(self) -> None:
        """Vangt alles op wat niet via een screenshot gaat: staff vinkt af of uit, keurt goed, stopt de bingo."""
        try:
            await self._stop_verlopen()
            inst = await self.bot.instellingen()
            if not inst.aan("bingo"):
                return
            staat = await self.service.actieve()
            self._onthoud_inleverkanalen(staat)
            if staat is None:  # niets gemist: een bingo die later start, haalt geen oude plaatjes op
                self._ingehaald = True
            if staat is not None:
                await self._haal_in(staat, inst)
                await self.werk_teaminfo_bij(staat, inst)
                sleutel = stand_sleutel(staat.inzendingen, staat.teams)
                if self._sleutels.get(str(staat.bingo["id"])) != sleutel:
                    await self.werk_scorebord_bij(staat, inst)
            for rij in await self.bot.repo.bingos_zonder_uitslag():
                try:
                    await self.werk_scorebord_bij(await self.service.staat(rij), inst, eind=True)
                    await self.bot.repo.log(f"🏁 Bingo afgelopen: {rij.get('titel')}, eindstand in #bingo gezet")
                except Exception:  # één bingo mag de rest niet ophouden
                    log.exception("Eindstand van bingo %s vastleggen mislukt", rij.get("id"))
        except Exception:
            log.exception("Bingo-scorebord bijwerken mislukt")

    async def _stop_verlopen(self) -> None:
        """Is de einddatum uit het dashboard voorbij, dan stopt de bingo vanzelf."""
        bingo = await self.bot.repo.actieve_bingo()
        nu = datetime.now(timezone.utc)
        if bingo and is_verlopen(bingo, nu) and await self.bot.repo.stop_bingo(str(bingo["id"]), nu.isoformat()):
            await self.bot.repo.log(f"⏱️ Bingo gestopt op de einddatum: {bingo.get('titel')}")

    @ververs.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    # ------------------------------------------------------------------ screenshots
    @commands.Cog.listener()
    async def on_message(self, bericht: discord.Message) -> None:
        if bericht.author.bot or bericht.guild is None or not bericht.attachments:
            return
        bijlagen = _afbeeldingen(bericht)
        if not bijlagen:
            return
        self._behandeld.add(bericht.id)  # vóór de eerste await, zodat het inhalen hem niet ook pakt
        inst = await self.bot.instellingen()
        team_id = None if inst.test_mode else self._inlever.get(bericht.channel.id)
        if not inst.aan("bingo") or (team_id is None and bericht.channel.id != inst.kanaal_voor("bingo")):
            return
        staat = await self.service.actieve()
        if staat is None:
            return
        await self._verwerk_bericht(bericht, bijlagen, staat, team_id, inst)

    async def _haal_in(self, staat: BingoStaat, inst: Instellingen) -> None:
        """Eén keer na een herstart: screenshots die binnenkwamen terwijl de bot weg was."""
        bingo_id = str(staat.bingo["id"])
        weg_sinds, terug = self.bot.vorige_hartslag, self.bot.gestart_op
        if self._ingehaald or weg_sinds is None or inst.test_mode:
            return
        sinds = max(weg_sinds - timedelta(minutes=2), terug - timedelta(days=1))
        if start := staat.bingo.get("gestart_op"):  # nooit plaatjes van vóór de bingo
            sinds = max(sinds, datetime.fromisoformat(str(start).replace("Z", "+00:00")))
        await self.bot.repo.ruim_hangende_inzendingen(bingo_id, terug)
        bekend = await self.bot.repo.bingo_bericht_ids(bingo_id, sinds - timedelta(minutes=5))
        gemist: list[tuple[discord.Message, str | None]] = []
        for kanaal_id in {*self._inlever, inst.kanaal_voor("bingo")} - {None}:
            kanaal = await self.bot._kanaal(kanaal_id)
            if not isinstance(kanaal, discord.TextChannel | discord.Thread):
                continue
            try:
                gemist += [(m, self._inlever.get(kanaal_id))
                           async for m in kanaal.history(after=sinds, oldest_first=True, limit=100)
                           if not m.author.bot and str(m.id) not in bekend and m.id not in self._behandeld
                           and _afbeeldingen(m)]
            except discord.Forbidden:
                log.warning("Gemiste screenshots in kanaal %s niet te lezen", kanaal_id)
        self._ingehaald = True
        for bericht, team_id in sorted(gemist, key=lambda g: g[0].id):
            await self._verwerk_bericht(bericht, _afbeeldingen(bericht), staat, team_id, inst)

    async def _verwerk_bericht(self, bericht: discord.Message, bijlagen: list[discord.Attachment],
                               staat: BingoStaat, team_id: str | None, inst: Instellingen) -> None:
        with contextlib.suppress(discord.HTTPException):
            await bericht.add_reaction("⏳")
        teksten: list[str] = []
        reacties: list[str] = []
        teams: dict[str, Team] = {}  # teams met een nieuwe afvinking: hun kaart gaat mee in het antwoord
        gezien: set[tuple] = set()  # (team, vakje, item) al afgevinkt door dit bericht
        for bijlage in bijlagen:
            try:
                async with self._slot:
                    staat = await self.service.actieve() or staat  # vers, na het wachten op het slot
                    uitkomst = await self.service.verwerk(
                        staat, data=await bijlage.read(), mime=(bijlage.content_type or "image/png").split(";")[0],
                        discord_id=str(bericht.author.id), naam=bericht.author.display_name,
                        rol_ids=[str(r.id) for r in getattr(bericht.author, "roles", [])],
                        channel_id=str(bericht.channel.id), message_id=str(bericht.id),
                        max_per_dag=inst.bingo_max_per_dag, tijdzone=inst.timezone,
                        team=staat.team(team_id) if team_id else None)
                if uitkomst.soort == GOEDGEKEURD and uitkomst.team and uitkomst.vakje:
                    sleutel = (uitkomst.team.id, uitkomst.vakje.id, uitkomst.item)
                    if sleutel in gezien and uitkomst.inzending_id:
                        uitkomst = await self._zelfde_drop(staat, uitkomst)
                    gezien.add(sleutel)
                teksten.append(antwoord_tekst(uitkomst, staat))
                reacties.append(REACTIE.get(uitkomst.soort, "❌"))
                if uitkomst.soort == GOEDGEKEURD and uitkomst.team:
                    teams[uitkomst.team.id] = uitkomst.team
                    if uitkomst.vakje:
                        await self.bot.repo.log(f"🎯 Bingo: {uitkomst.item or uitkomst.vakje.naam} voor tegel "
                                                f"{uitkomst.vakje.positie + 1} van {uitkomst.team.naam} "
                                                f"(door {bericht.author.display_name}, AI)")
                if uitkomst.soort in ("geen_team", "limiet"):
                    break  # voor de volgende screenshots geldt hetzelfde
            except Exception:  # één kapotte screenshot mag de andere niet ophouden
                log.exception("Bingo-screenshot verwerken mislukt")
                teksten.append("⚠️ Er ging iets mis bij het verwerken. Staff kan hem in het dashboard alsnog afvinken.")
                reacties.append("⚠️")
        if len(bijlagen) > 1 and len(teksten) > 1:
            teksten = [f"{nr}. {t}" for nr, t in enumerate(teksten, 1)]
        if sum(1 for _ in bericht.attachments) > len(bijlagen) >= MAX_BIJLAGEN:
            teksten.append(f"Ik keek alleen naar de eerste {MAX_BIJLAGEN} screenshots; "
                           "zet de rest in een nieuw bericht.")
        bestand = None
        try:
            bestand = await self._kaartbestand(staat, next(iter(teams.values()))) if teams else None
        except Exception:  # zonder kaart komt het antwoord er wel
            log.exception("Bingokaart tekenen mislukt")
        try:
            await bericht.reply("\n".join(teksten)[:2000], file=bestand,
                                allowed_mentions=GEEN_MENTIONS, mention_author=False)
        except Exception:
            log.exception("Bingo-antwoord plaatsen mislukt")
        if teams:
            try:
                await self.werk_scorebord_bij(staat, inst)
                await self.werk_teaminfo_bij(staat, inst)
            except Exception:  # het scorebord is bijzaak; de ronde probeert het zo opnieuw
                log.exception("Bingo-scorebord bijwerken na screenshot mislukt")
        with contextlib.suppress(discord.HTTPException):
            if self.bot.user:
                await bericht.remove_reaction("⏳", self.bot.user)
            await bericht.add_reaction(min(reacties, key=lambda r: ERNST.index(r) if r in ERNST else 0))

    async def _zelfde_drop(self, staat: BingoStaat, u: Uitkomst) -> Uitkomst:
        """Twee screenshots in één bericht met hetzelfde item (bv. kist én chat): staff telt na."""
        reden = "Zelfde item twee keer in één bericht; staff kijkt of het twee drops zijn."
        await self.bot.repo.werk_inzending_bij(str(u.inzending_id), {
            "status": TWIJFEL, "reden": reden, "beoordeeld_door": None, "beoordeeld_op": None})
        for i in staat.inzendingen:
            if i.get("id") == u.inzending_id:
                i["status"] = TWIJFEL
        return replace(u, soort=TWIJFEL, reden=reden)

    # ------------------------------------------------------------------ vanuit het dashboard
    async def plaats_kaart(self, payload: dict, inst: Instellingen) -> str:
        """Opdracht `bingo_kaart`: na een beoordeling, voor één team, of voor alle teams (start)."""
        inzending = None
        if payload.get("inzending_id"):
            inzending = await self.bot.repo.inzending(str(payload["inzending_id"]))
            if inzending is None:
                raise RuntimeError("inzending niet gevonden")
        bingo_id = str(payload.get("bingo_id") or (inzending or {}).get("bingo_id") or "")
        bingo = await self.bot.repo.bingo(bingo_id)
        if bingo is None:
            raise RuntimeError("bingo niet gevonden")
        staat = await self.service.staat(bingo)

        if inzending is not None:
            team = staat.team(str(inzending.get("team_id")))
            vakje = next((v for v in staat.vakjes if v.id == str(inzending.get("vakje_id"))), None)
            if inzending["status"] == GOEDGEKEURD and team and vakje:
                tekst = telt_tekst(vakje, inzending.get("item"), staat.standen(team.id).get(vakje.id), team, staat,
                                   " (goedgekeurd door staff)")
            else:
                tekst, team = f"❌ Niet goedgekeurd door staff. {inzending.get('reden') or ''}".strip(), None
            await self._antwoord(staat, inzending.get("channel_id"), inzending.get("message_id"), tekst, team, inst)
            return "Antwoord met kaart geplaatst." if team else "Afwijzing gemeld."

        fout_kanalen = None
        if payload.get("start") and not inst.test_mode and wil_teamkanalen(bingo, staat.teams):
            try:
                await self.kanalen.werk_bij(bingo_id, self.service.teams, inst)
            except Exception as fout:  # de bingo gaat gewoon door, dan in #bingo
                log.exception("Teamkanalen maken bij de start mislukt")
                fout_kanalen = str(fout) or type(fout).__name__
            staat = await self.service.staat(bingo)  # met de nieuwe kanalen
        self._onthoud_inleverkanalen(staat if bingo.get("status") == "actief" else None)

        teams = [staat.team(str(payload["team_id"]))] if payload.get("team_id") else staat.teams
        teams = [t for t in teams if t]
        if not teams:
            raise RuntimeError("deze bingo heeft nog geen teams")
        aantal = len(teams)
        met_kanaal = [] if inst.test_mode else [
            t for t in teams if t.kanalen.get("info") and t.kanalen.get("inleveren")]
        eigen = str(bingo.get("aankondiging") or "").strip() if payload.get("start") else ""
        tekst_mislukt = False
        if eigen:  # precies de tekst van staff, in #bingo; de kaarten volgen ook als dit mislukt
            tekst_mislukt = await self.bot.stuur("bingo", eigen, instellingen=inst) is None
        if met_kanaal:
            # Kaart in het eigen infokanaal van het team; opnieuw tekenen, ook als er niets veranderde.
            for team in met_kanaal:
                self._info_sleutels.pop(team.id, None)
            goed = await self.werk_teaminfo_bij(staat, inst)
            met_kanaal = [t for t in met_kanaal if t.id in goed]
            teams = [t for t in teams if t not in met_kanaal]  # de rest krijgt de kaart in #bingo
            if payload.get("start") and met_kanaal and not eigen:
                await self.bot.stuur("bingo", f"🎯 **{bingo['titel']}**: de bingo is begonnen! Je kaart staat in het "
                                     "infokanaal van je team, je drops zet je in het inleverkanaal.", instellingen=inst)
        for i, team in enumerate(teams):
            intro = (f"🎯 **{bingo['titel']}**: de bingo is begonnen! Plaats hier een screenshot van je drop."
                     if payload.get("start") and i == 0 and not met_kanaal and not eigen
                     else f"Kaart van team {team.naam}")
            if await self.bot.stuur("bingo", intro, instellingen=inst,
                                    bestand=await self._kaartbestand(staat, team)) is None:
                raise RuntimeError("geen bingokanaal ingesteld (in testmodus: #test)")
        if payload.get("start"):
            await self.werk_scorebord_bij(staat, inst)
            if tekst_mislukt:
                raise RuntimeError("de bingo is gestart, maar je startbericht kwam niet in #bingo: plaats het zelf")
            if fout_kanalen:
                raise RuntimeError(f"de bingo is gestart, maar niet alle teamkanalen zijn klaar: {fout_kanalen}")
            return f"{aantal} kaart(en) en het live scorebord geplaatst."
        return f"{aantal} kaart(en) geplaatst."

    async def lees_kaart(self, payload: dict) -> str:
        """Opdracht `bingo_lezen`: Gemini stelt de tegels voor uit het geüploade kaartplaatje."""
        bingo = await self.bot.repo.bingo(str(payload.get("bingo_id") or ""))
        if bingo is None:
            raise RuntimeError("bingo niet gevonden")
        regels, twijfel = await self.service.lees_kaart(bingo)
        extra = f", {twijfel} om te controleren" if twijfel else ""
        return f"Voorstel klaar: {len(regels)} tegels{extra}. Bekijk het in het dashboard."

    # ------------------------------------------------------------------ inhoud (ook voor /vvv)
    async def kaart_inhoud(self, gebruiker: discord.abc.User, team: str | None = None) -> Inhoud:
        """Bingokaart van je eigen team, of van het team dat je noemt."""
        staat = await self.service.actieve()
        if staat is None:
            raise GeenInhoud("Er loopt nu geen bingo.")
        if team:
            gekozen = staat.team_op_naam(team)
        else:
            rollen = [str(r.id) for r in getattr(gebruiker, "roles", [])]
            gekozen = kies_team(staat.teams, str(gebruiker.id), rollen)
        if gekozen is None:
            namen = ", ".join(t.naam for t in staat.teams) or "nog geen"
            raise GeenInhoud(f"Welk team? Teams: {namen}" if team or staat.teams else "Er zijn nog geen teams.")
        return {"content": f"**{staat.bingo['titel']}** · team {gekozen.naam}",
                "file": await self._kaartbestand(staat, gekozen)}

    async def stand_inhoud(self) -> Inhoud:
        staat = await self.service.actieve()
        if staat is None:
            raise GeenInhoud("Er loopt nu geen bingo.")
        plekken = eindstand(staat.grootte, staat.teams, staat.vakjes, staat.inzendingen)
        regels = [plek_regel(p) for p in plekken]
        return {"embed": embed(f"🎯 {staat.bingo['titel']}", "\n".join(regels) or "Nog geen teams.")}

    async def geschiedenis_inhoud(self) -> Inhoud:
        rijen = await self.bot.repo.afgelopen_bingos(10)
        if not rijen:
            raise GeenInhoud("Er is nog geen bingo afgelopen.")
        inst = await self.bot.instellingen()
        zone = ZoneInfo(inst.timezone)
        regels = []
        for r in rijen:
            eind = r.get("geeindigd_op")
            datum = (datetime.fromisoformat(str(eind).replace("Z", "+00:00")).astimezone(zone).strftime("%d-%m-%Y")
                     if eind else "")
            regels.append(f"**{r['titel']}**{f' · {datum}' if datum else ''}\n🏆 {winnaar_tekst(r.get('uitslag'))}")
        return {"embed": embed("📜 Afgelopen bingo's", "\n\n".join(regels)[:4000])}

    # ------------------------------------------------------------------ commando's
    # Kaart, stand en geschiedenis zie je eerst alleen zelf; met "Delen in kanaal" ziet iedereen het.
    @commands.hybrid_group(name="bingo", description="PvM-bingo: kaart en stand", fallback="kaart",
                           invoke_without_command=True)
    async def bingo(self, ctx: commands.Context, *, team: str | None = None) -> None:
        """Toon de bingokaart van je eigen team, of van een ander team."""
        await stuur_met_delen(ctx, lambda: self.kaart_inhoud(ctx.author, team))

    @bingo.command(name="stand", description="Stand van alle bingoteams")
    async def stand(self, ctx: commands.Context) -> None:
        await stuur_met_delen(ctx, self.stand_inhoud)

    @bingo.command(name="geschiedenis", description="Uitslagen van afgelopen bingo's")
    async def geschiedenis(self, ctx: commands.Context) -> None:
        await stuur_met_delen(ctx, self.geschiedenis_inhoud)

    @bingo.command(name="team", description="(Staff) Zet een lid in een bingoteam")
    @staff
    async def team(self, ctx: commands.Context, teamnaam: str, lid: discord.Member) -> None:
        staat = await self.service.actieve()
        if staat is None:
            await ctx.send("Er loopt nu geen bingo.", ephemeral=True)
            return
        doel = staat.team_op_naam(teamnaam)
        if doel is None:
            await ctx.send(f"Team '{teamnaam}' bestaat niet. Teams: {', '.join(t.naam for t in staat.teams)}",
                           ephemeral=True)
            return
        lid_id = str(lid.id)
        for t in staat.teams:  # uit een eventueel ander team halen
            if lid_id in t.leden and t.id != doel.id:
                await self.bot.repo.zet_teamleden(t.id, [x for x in t.leden if x != lid_id])
        if lid_id not in doel.leden:
            await self.bot.repo.zet_teamleden(doel.id, [*doel.leden, lid_id])
        await ctx.send(f"{lid.display_name} zit nu in team {doel.naam}.", allowed_mentions=GEEN_MENTIONS)
        if any(t.kanalen for t in staat.teams):  # wie wisselt, ziet meteen alleen de kanalen van het nieuwe team
            try:
                await self.kanalen.werk_bij(str(staat.bingo["id"]), self.service.teams, await self.bot.instellingen(),
                                            alleen_bestaande=True)
            except Exception as fout:
                log.exception("Teamkanalen bijwerken na /bingo team mislukt")
                await ctx.send(f"De rechten van de teamkanalen zijn nog niet bijgewerkt: {fout}", ephemeral=True)

    async def _team_keuzes(self, huidig: str) -> list[discord.app_commands.Choice[str]]:
        """Teamnamen van de lopende bingo; hooguit één keer per minuut uit de database."""
        if time.monotonic() - self._teamnamen_tijd > 60:
            try:
                self._teamnamen = await self.bot.repo.actieve_teamnamen()
                self._teamnamen_tijd = time.monotonic()
            except Exception:  # noqa: BLE001 - aanvullen mag nooit een fout tonen
                return []
        return [discord.app_commands.Choice(name=n[:100], value=n[:100])
                for n in team_suggesties(self._teamnamen, huidig)]

    @bingo.autocomplete("team")
    async def _bingo_team(self, interaction: discord.Interaction, huidig: str):
        return await self._team_keuzes(huidig)

    @team.autocomplete("teamnaam")
    async def _team_teamnaam(self, interaction: discord.Interaction, huidig: str):
        return await self._team_keuzes(huidig)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Bingo(bot))
