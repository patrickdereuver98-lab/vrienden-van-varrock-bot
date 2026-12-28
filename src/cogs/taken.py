"""Koppeling met het dashboard: hartslag en de takenwachtrij (`bot_opdrachten`).

Het dashboard zet een opdracht klaar; deze cog pakt hem binnen 30 seconden op,
voert hem uit en schrijft het resultaat terug (en in het logboek).
"""

from __future__ import annotations

import asyncio
import logging
import math
import re
import time
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands, tasks

from src.bot.vvv_bot import VvvBot
from src.cogs.dms import DMS_DICHT, MAX_PER_RONDE, PAUZE
from src.db.repository import event_uit_rij
from src.services.ai_voorbeelden import Voorbeeld, nieuwe_aankondigingen, voorbeeld_uit_rij
from src.services.bot_rechten import ontbrekend

log = logging.getLogger(__name__)

TE_LAAT = timedelta(hours=2)
VOORBEELDEN_VERVERSEN = 120  # seconden; nieuwe voorbeelden uit het dashboard gelden binnen 2 minuten

OPDRACHT_LABELS = {
    "wom_sync": "WOM-sync",
    "rankcheck": "rank-check",
    "commands_sync": "slash-commands opnieuw registreren",
    "test_bericht": "testbericht",
    "event_bericht": "eventbericht plaatsen",
    "ai_concept": "AI-concept schrijven",
    "bericht_sturen": "bericht plaatsen",
    "stemmen_tellen": "stemmen tellen",
    "stem_uitslag": "uitslag onder stembericht zetten",
    "rol_sync": "Discord-rol bijwerken",
    "rank_vinken": "rank-ups afvinken",
    "bingo_kaart": "bingokaart plaatsen",
    "bingo_lezen": "bingokaart laten lezen",
    "bingo_kanalen": "teamkanalen van de bingo",
    "server_lijsten": "kanalen en rollen ophalen",
    "event_bijwerken": "event bijwerken in Discord",
    "lid_dm": "DM aan een lid",
    "wiel_draai": "wiel draaien",
    "wiel_zet": "pet op het wiel zetten",
    "clanpot_bericht": "update over de clanpot plaatsen",
}


def te_laat(gepland: str | None, nu: datetime) -> bool:
    """Een ingepland bericht dat meer dan 2 uur te laat zou komen, gaat niet meer vanzelf de deur uit."""
    return bool(gepland) and nu - datetime.fromisoformat(str(gepland).replace("Z", "+00:00")) > TE_LAAT

def bericht_tekst(bericht) -> str:
    """Leesbare inhoud van een bericht: tekst (met namen), embeds en hoeveel bijlagen erbij zitten."""
    delen = [bericht.clean_content]
    for e in bericht.embeds:
        delen += [e.title, e.description, *(f"{v.name}: {v.value}" for v in e.fields)]
    if bericht.attachments:
        delen.append(f"[bijlagen: {len(bericht.attachments)}]")
    return "\n".join(d for d in delen if d).strip()


def genoemde_ids(bericht, tekst: str) -> list[str]:
    """Discord-ID's uit het bericht én uit embeds (daar blijven ze als <@id> staan)."""
    return list(dict.fromkeys([str(i) for i in bericht.raw_mentions] + re.findall(r"<@!?(\d+)>", tekst)))


class Taken(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self._hersteld = False
        self._voorbeelden_op: float | None = None
        self.ronde.start()

    def cog_unload(self) -> None:
        self.ronde.cancel()

    @tasks.loop(seconds=30)
    async def ronde(self) -> None:
        try:
            if not self._hersteld:
                await self.bot.repo.herstel_hangende_opdrachten()
                try:
                    await self.bot.repo.herstel_hangende_concepten()
                except Exception as fout:  # tabel nog niet gemigreerd: niet de hele ronde laten vallen
                    log.warning("Concepten herstellen mislukt: %s", type(fout).__name__)
                self._hersteld = True
            await self._hartslag()
            await self.bot.bewaar_ai_gebruik()
            await self._ververs_voorbeelden()
            # Prefix en bijnaam uit het dashboard binnen 30 seconden doorvoeren.
            await self.bot.pas_identiteit_toe(await self.bot.instellingen())
            for opdracht in await self.bot.repo.wachtende_opdrachten():
                if await self.bot.repo.claim_opdracht(opdracht["id"]):
                    await self._voer_uit(opdracht)
            await self._verstuur_dms()
        except Exception:
            log.exception("Takenronde mislukt")

    async def _verstuur_dms(self) -> None:
        """Staff-DM's rustig aan en na de rest: hooguit een paar per ronde, met de pauze van de Dms-cog."""
        dms = self.bot.get_cog("Dms")
        nu = datetime.now(timezone.utc)
        if dms is not None and dms.afkoelt(nu):
            return
        for i, opdracht in enumerate(await self.bot.repo.wachtende_opdrachten("lid_dm", MAX_PER_RONDE)):
            if i:
                await asyncio.sleep(PAUZE)
            if await self.bot.repo.claim_opdracht(opdracht["id"]):
                await self._voer_uit(opdracht)
            if dms is not None and dms.afkoelt(nu):
                return

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    async def _ververs_voorbeelden(self, nu: bool = False) -> None:
        """Voorbeelden en lessen van staff naar de Gemini-writer (elke 2 minuten, of meteen)."""
        vorige = self._voorbeelden_op
        if not nu and vorige is not None and time.monotonic() - vorige < VOORBEELDEN_VERVERSEN:
            return
        self._voorbeelden_op = time.monotonic()
        try:
            rijen = await self.bot.repo.ai_voorbeelden()
        except Exception as fout:  # tabel nog niet gemigreerd of storing: oude lijst houden
            log.warning("AI-voorbeelden ophalen mislukt: %s", type(fout).__name__)
            return
        self.bot.gemini.voorbeelden = [v for v in map(voorbeeld_uit_rij, rijen) if v is not None]

    async def _hartslag(self) -> None:
        guild = self.bot.guild()
        ik = getattr(guild, "me", None)  # kan ontbreken zolang de server nog niet helemaal geladen is
        await self.bot.repo.hartslag({
            "gestart_op": self.bot.gestart_op.isoformat(),
            "latency_ms": round(self.bot.latency * 1000) if math.isfinite(self.bot.latency) else None,
            "guild_naam": guild.name if guild else None,
            "ontbrekende_rechten": (ontbrekend(lambda v: getattr(ik.guild_permissions, v, False))
                                    if ik else []),
            "guild_id": str(guild.id) if guild else None,
            "application_id": str(self.bot.application_id) if self.bot.application_id else None,
            "servers": [{"id": str(g.id), "naam": g.name} for g in self.bot.guilds],
            "gemini_actief": self.bot.gemini.actief,
            "wom_api_key": bool(self.bot.config.wom_api_key),
            "aantal_commands": len(self.bot.tree.get_commands()),
        })

    async def _voer_uit(self, opdracht: dict) -> None:
        soort = opdracht["soort"]
        label = OPDRACHT_LABELS.get(soort, soort)
        door = opdracht.get("aangevraagd_door") or "dashboard"
        try:
            if te_laat(opdracht.get("uitvoeren_vanaf"), datetime.now(timezone.utc)):
                raise RuntimeError("de bot was offline op het geplande moment. Verstuur het opnieuw als het nog klopt")
            resultaat = await self._resultaat(soort, opdracht.get("payload") or {})
            ok = True
        except Exception as fout:
            log.exception("Opdracht %s mislukt", soort)
            resultaat, ok = f"Mislukt: {fout}" if str(fout) else f"Mislukt: {type(fout).__name__}", False
        await self.bot.repo.rond_opdracht_af(opdracht["id"], ok, resultaat)
        if soort == "lid_dm":  # niet in de opdracht bewaren; het verzendlog heeft hem 90 dagen
            member_id = str((opdracht.get("payload") or {}).get("member_id") or "")
            await self.bot.repo.wis_dm_tekst(opdracht["id"], member_id)
        await self.bot.repo.log(f"🛠️ {label}: {resultaat}"[:2000], "info" if ok else "fout",
                                door=door, actie=f"taak.{soort}")

    async def vink_rankups(self, ids: list[int]) -> str:
        """Zet ✅ onder rank-up-berichten waarvan alle rank-ups zijn afgevinkt."""
        gelukt = 0
        gezien: set[str] = set()
        for m in await self.bot.repo.meldingen(ids):
            if not (m.get("channel_id") and m.get("message_id")) or m["message_id"] in gezien:
                continue
            gezien.add(m["message_id"])
            # Een dagbericht bevat meerdere rank-ups: pas ✅ als ze allemaal zijn afgevinkt.
            if any(not o.get("afgevinkt_op") for o in await self.bot.repo.meldingen_op_bericht(m["message_id"])):
                continue
            kanaal = self.bot.get_channel(int(m["channel_id"]))
            if not isinstance(kanaal, discord.abc.Messageable):
                continue
            try:
                await kanaal.get_partial_message(int(m["message_id"])).add_reaction("✅")
                gelukt += 1
            except discord.HTTPException as fout:
                log.warning("✅ zetten mislukt op %s: %s", m["message_id"], fout)
        return f"{len(ids)} rank-ups afgevinkt, ✅ gezet onder {gelukt} Discord-bericht(en)."

    def _events(self):
        events = self.bot.get_cog("Events")
        if events is None:
            raise RuntimeError("de events-module is niet geladen")
        return events

    async def _concept_en_event(self, concept_id: str) -> tuple[dict, dict]:
        concept = await self.bot.repo.ai_concept(concept_id) if concept_id else None
        if concept is None:
            raise RuntimeError("concept niet gevonden")
        rij = await self.bot.repo.event(str(concept.get("event_id") or ""))
        if rij is None or rij.get("status") not in ("gepland", "actief"):
            await self.bot.repo.werk_ai_concept_bij(concept_id, {
                "status": "weggegooid", "fout": "Het event is niet meer gepland of bezig."})
            raise RuntimeError("het event is niet meer gepland of bezig")
        return concept, rij

    async def _schrijf_concept(self, concept_id: str, inst) -> str:
        """Gemini schrijft het bericht; het komt als concept in het dashboard, nog niet in Discord."""
        los = await self.bot.repo.ai_concept(concept_id) if concept_id else None
        if los is not None and los.get("soort") == "bericht":
            return await self._schrijf_bericht(los)
        concept, rij = await self._concept_en_event(concept_id)
        if concept.get("status") != "schrijven":
            return "Concept was al geschreven of weggegooid."
        await self._ververs_voorbeelden(nu=True)  # net toegevoegde voorbeelden meteen gebruiken
        try:
            tekst, ai = await self._events().schrijf_concept(event_uit_rij(rij), concept.get("wens") or None, inst)
        except Exception:
            await self.bot.repo.werk_ai_concept_bij(concept_id, {
                "status": "klaar", "fout": "Schrijven mislukte. Schrijf de tekst zelf of probeer opnieuw."},
                alleen_als="schrijven")
            raise
        tekst = tekst.strip()[:1900]
        await self.bot.repo.werk_ai_concept_bij(concept_id, {
            "status": "klaar", "ai_tekst": tekst, "tekst": tekst,
            "fout": None if ai else "Gemini gaf geen tekst (geen key, budget op of fout): dit is de vaste tekst.",
        }, alleen_als="schrijven")
        return "Concept klaar; staat in het dashboard om na te kijken."

    async def _schrijf_bericht(self, concept: dict) -> str:
        """Los bericht of poll (Berichten > Bericht maken). Versturen gaat daarna als gewoon `bericht_sturen`."""
        concept_id = concept["id"]
        if concept.get("status") != "schrijven":
            return "Concept was al geschreven of weggegooid."
        invoer = concept.get("invoer") or {}
        await self._ververs_voorbeelden(nu=True)
        try:
            soort = "poll" if invoer.get("stemmen") else "bericht"
            try:
                rijen = await self.bot.repo.bericht_templates()
            except Exception as fout:  # zonder templates kan Gemini ook schrijven
                log.warning("Templates ophalen mislukt: %s", type(fout).__name__)
                rijen = []
            uitleg = "vast template: [woorden] tussen blokhaken zijn invulplekken, neem die nooit over"
            templates = [Voorbeeld(soort="bericht", tekst=str(r["inhoud"]), situatie=uitleg)
                         for r in rijen if r.get("soort") == soort and r.get("inhoud")]
            tekst, ai = await self.bot.gemini.schrijf_bericht(
                invoer, await self.bot.teksten(), templates=templates, vorige=concept.get("tekst") or None)
        except Exception:
            await self.bot.repo.werk_ai_concept_bij(concept_id, {
                "status": "klaar", "fout": "Schrijven mislukte. Schrijf de tekst zelf of probeer opnieuw."},
                alleen_als="schrijven")
            raise
        velden = {"status": "klaar", "fout": None}
        if ai:
            velden |= {"ai_tekst": tekst, "tekst": tekst}
        elif concept.get("tekst"):  # herschrijven mislukt: de vorige versie blijft staan
            velden["fout"] = "Gemini gaf geen tekst (geen key, budget op of fout). Je vorige versie staat er nog."
        else:
            velden |= {"tekst": tekst,
                       "fout": "Gemini gaf geen tekst (geen key, budget op of fout): dit is de vaste tekst."}
        await self.bot.repo.werk_ai_concept_bij(concept_id, velden, alleen_als="schrijven")
        return "Concept klaar; staat bij Berichten om na te kijken."

    async def _plaats_concept(self, concept_id: str, inst) -> str:
        """Plaats de tekst die staff heeft nagekeken, precies zoals hij is."""
        concept, rij = await self._concept_en_event(concept_id)
        if concept.get("status") != "plaatsen":
            return "Concept was al geplaatst of weggegooid."
        tekst = str(concept.get("tekst") or "").strip()
        if not tekst:
            await self.bot.repo.werk_ai_concept_bij(concept_id, {"status": "klaar", "fout": "De tekst is leeg."},
                                                    alleen_als="plaatsen")
            raise RuntimeError("de tekst is leeg")
        try:
            bericht = await self._events().plaats_bericht(event_uit_rij(rij), None, inst, tekst=tekst)
        except Exception as fout:
            # Alleen terug naar 'klaar' als er zeker niets in Discord kwam (anders dubbel plaatsen).
            await self.bot.repo.werk_ai_concept_bij(concept_id, {
                "status": "klaar", "fout": f"Plaatsen mislukte: {fout}"[:300]}, alleen_als="plaatsen")
            raise
        if bericht is None:
            await self.bot.repo.werk_ai_concept_bij(concept_id, {
                "status": "klaar", "fout": "Geen kanaal ingesteld (in testmodus: #test)."}, alleen_als="plaatsen")
            raise RuntimeError("geen kanaal ingesteld (in testmodus: #test)")
        await self.bot.repo.werk_ai_concept_bij(concept_id, {
            "status": "geplaatst", "bericht_id": str(bericht.id), "fout": None})
        return f"Geplaatst in #{getattr(bericht.channel, 'name', 'events')}."

    async def _lees_voorbeelden(self, kanaal_id: str, door: str | None) -> str:
        """De laatste berichten uit een gekozen kanaal als voorbeeld voor Gemini bewaren."""
        kanaal = await self.bot._kanaal(int(kanaal_id)) if kanaal_id.isdigit() else None
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            raise RuntimeError("de bot kan dit kanaal niet zien")
        try:
            teksten = [m.content async for m in kanaal.history(limit=200) if not m.author.bot]
        except discord.Forbidden as fout:
            raise RuntimeError("de bot mag de geschiedenis van dit kanaal niet lezen") from fout
        nieuw = nieuwe_aankondigingen(teksten, await self.bot.repo.ai_voorbeeld_teksten())
        if nieuw:
            await self.bot.repo.bewaar_aankondigingen(nieuw, door)
        return f"{len(nieuw)} nieuwe voorbeelden uit #{kanaal.name} ({len(teksten)} berichten gelezen)."

    async def _archiveer_kanaal(self, kanaal_id: str) -> str:
        """Alle berichten van een kanaal met datum, schrijver en namen bewaren (voor oude uitslagen)."""
        kanaal = await self.bot._kanaal(int(kanaal_id)) if kanaal_id.isdigit() else None
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            raise RuntimeError("de bot kan dit kanaal niet zien")
        rijen = []
        try:
            async for m in kanaal.history(limit=None):
                tekst = bericht_tekst(m)
                if tekst:
                    rijen.append({
                        "bericht_id": str(m.id), "kanaal_id": kanaal_id, "auteur": m.author.display_name,
                        "van_bot": m.author.bot, "geplaatst_op": m.created_at.isoformat(), "tekst": tekst,
                        "genoemd": genoemde_ids(m, tekst),
                    })
        except discord.Forbidden as fout:
            raise RuntimeError("de bot mag de geschiedenis van dit kanaal niet lezen") from fout
        await self.bot.repo.bewaar_archief(rijen)
        return f"{len(rijen)} berichten uit #{kanaal.name} bewaard in het archief."

    async def _dm_lid(self, member_id: str, tekst: str, inst) -> str:
        """DM die staff in het dashboard schreef. In testmodus krijgen leden geen DM's."""
        if inst.test_mode:
            raise RuntimeError("testmodus staat aan: leden krijgen geen DM's")
        lid = await self.bot.repo.lid(member_id)
        if not lid or not lid.get("discord_id") or lid.get("status") == "verlaten":
            raise RuntimeError("dit lid is niet (meer) aan Discord gekoppeld")
        if not tekst.strip():
            raise RuntimeError("lege tekst")
        rsn = (await self.bot.repo.primaire_rsns([member_id])).get(member_id, "dit lid")
        try:
            gebruiker = await self.bot.fetch_user(int(lid["discord_id"]))
            await gebruiker.send(tekst[:2000], allowed_mentions=discord.AllowedMentions.none())
        except discord.HTTPException as fout:
            if fout.code == DMS_DICHT:
                await self.bot.repo.log(f"✉️ Geen DM naar {rsn}: DM's staan dicht.", actie="dm.mislukt")
                return f"Geen DM naar {rsn}: DM's staan dicht."
            dms = self.bot.get_cog("Dms")
            if fout.status != 400 and dms is not None:
                dms.koel_af(datetime.now(timezone.utc))
            raise RuntimeError(f"DM naar {rsn} geweigerd door Discord (code {fout.code})") from fout
        return f"DM verstuurd aan {rsn}."

    async def _resultaat(self, soort: str, payload: dict) -> str:
        inst = await self.bot.instellingen()
        progressie = self.bot.get_cog("Progressie")
        if soort in ("wom_sync", "rankcheck") and progressie is None:
            raise RuntimeError("de progressie-module is niet geladen")
        if soort == "wom_sync":
            return await progressie.volledige_sync(inst)
        if soort in ("wiel_draai", "wiel_zet"):
            wiel = self.bot.get_cog("WheelOfPets")
            if wiel is None:
                raise RuntimeError("de wiel-module is niet geladen")
            categorie = str(payload.get("categorie") or "")
            door = str(payload.get("door") or "dashboard")
            if soort == "wiel_zet":
                return await wiel.zet(categorie, str(payload.get("pet") or ""), door)
            return await wiel.draai_en_meld(categorie or None, door, str(payload.get("pet") or ""))
        if soort == "clanpot_bericht":
            clanpot = self.bot.get_cog("Clanpot")
            if clanpot is None:
                raise RuntimeError("de clanpot-module is niet geladen")
            return await clanpot.plaats(payload, inst)
        if soort == "rank_vinken":
            return await self.vink_rankups([int(i) for i in payload.get("ids") or []])
        if soort == "rol_sync" and payload.get("na_koppelen"):
            lid = await self.bot.repo.lid(str(payload.get("member_id") or ""))
            landing = self.bot.get_cog("Landing")
            rank = await landing.na_koppelen(str(lid["discord_id"])) if landing and lid and lid.get("discord_id") \
                else None
            return f"Rank-rol {rank} gegeven." if rank else "Geen rank-rol nodig na het koppelen."
        if soort == "rol_sync":
            if progressie is None:
                raise RuntimeError("de progressie-module is niet geladen")
            return await progressie.zet_rol_voor_lid(str(payload.get("member_id") or ""),
                                                     payload.get("van") or None, inst)
        if soort == "rankcheck":
            return await progressie.rankcheck(inst)
        if soort == "lid_dm":
            return await self._dm_lid(str(payload.get("member_id") or ""), str(payload.get("tekst") or ""), inst)
        if soort == "commands_sync":
            return f"{await self.bot.sync_commands()} slash-commands geregistreerd."
        if soort == "voorbeelden_lezen":
            if payload.get("archief"):
                return await self._archiveer_kanaal(str(payload.get("kanaal_id") or ""))
            return await self._lees_voorbeelden(str(payload.get("kanaal_id") or ""), payload.get("door"))
        if soort == "test_bericht":
            bericht = await self.bot.stuur("bot_logs", "👋 Testbericht vanuit het dashboard: de bot werkt.",
                                           instellingen=inst)
            if bericht is None:
                raise RuntimeError("geen #bot-logs-kanaal ingesteld")
            return f"Verstuurd naar #{getattr(bericht.channel, 'name', 'bot-logs')}."
        if soort == "ai_concept":
            return await self._schrijf_concept(str(payload.get("concept_id") or ""), inst)
        if soort == "event_bericht":
            events = self._events()
            concept_id = str(payload.get("concept_id") or "")
            if concept_id:
                return await self._plaats_concept(concept_id, inst)
            rij = await self.bot.repo.event(str(payload.get("event_id") or ""))
            if rij is None:
                raise RuntimeError("event niet gevonden")
            bericht = await events.plaats_bericht(event_uit_rij(rij), payload.get("wens") or None, inst)
            if bericht is None:
                raise RuntimeError("geen kanaal ingesteld (in testmodus: #test)")
            return f"Geplaatst in #{getattr(bericht.channel, 'name', 'events')}."
        if soort in ("bericht_sturen", "stemmen_tellen", "stem_uitslag"):
            polls = self.bot.get_cog("Polls")
            if polls is None:
                raise RuntimeError("de polls-module is niet geladen")
            bericht_id = str(payload.get("bericht_id") or "")
            if soort == "bericht_sturen":
                return await polls.plaats(bericht_id, inst)
            return await (polls.tel(bericht_id) if soort == "stemmen_tellen" else polls.uitslag(bericht_id))
        if soort == "bingo_kaart":
            bingo = self.bot.get_cog("Bingo")
            if bingo is None:
                raise RuntimeError("de bingo-module is niet geladen")
            return await bingo.plaats_kaart(payload, inst)
        if soort == "bingo_kanalen":
            bingo = self.bot.get_cog("Bingo")
            if bingo is None:
                raise RuntimeError("de bingo-module is niet geladen")
            return await bingo.teamkanalen(payload, inst)
        if soort == "bingo_lezen":
            bingo = self.bot.get_cog("Bingo")
            if bingo is None:
                raise RuntimeError("de bingo-module is niet geladen")
            return await bingo.lees_kaart(payload)
        if soort == "server_lijsten":
            polls = self.bot.get_cog("Polls")
            if polls is None:
                raise RuntimeError("de polls-module is niet geladen")
            return await polls.ververs_serverlijsten()
        if soort == "event_bijwerken":
            events = self.bot.get_cog("Events")
            if events is None:
                raise RuntimeError("de events-module is niet geladen")
            rij = await self.bot.repo.event(str(payload.get("event_id") or ""))
            if rij is None:
                raise RuntimeError("event niet gevonden")
            return await events.werk_discord_bij(rij, inst)
        raise ValueError(f"onbekende opdracht '{soort}'")


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Taken(bot))
