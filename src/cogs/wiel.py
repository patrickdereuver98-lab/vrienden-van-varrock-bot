"""Wheel of Pets in Discord. Regels: `services/wiel_engine.py`, plaatje: `services/wiel_plaatje.py`.

Zo min mogelijk berichten (les 19):
- één draaiend wiel per nieuwe pet (met daarin wie er gewonnen heeft),
- per wiel één aankondiging vóór het vanzelf doordraait,
- één vastgepind bord met wat er op de wielen staat en het leaderboard (wordt bewerkt).
Onder screenshots alleen een reactie, plus een reden bij ❌ en bij 🔎 (met knoppen voor staff).
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import io
import logging
import re
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from typing import Any

import discord
from discord import app_commands
from discord.ext import commands, tasks

from src.bot.commando import is_staff, staff, staffdrempel
from src.bot.herstel import WACHT, Onbekend, geef_op, zoek_bericht
from src.bot.rollen import uitdeelbare_rol
from src.bot.vvv_bot import VvvBot, embed
from src.gedeeld import laad
from src.services.bingo_service import MAX_BESTAND, TOEGESTANE_TYPES
from src.services.instellingen import Instellingen
from src.services.osrs import normaliseer_rsn
from src.services.wiel_engine import (
    AFGEKEURD,
    GOEDGEKEURD,
    TWIJFEL,
    OpHetWiel,
    Pet,
    PetBesluit,
    WielConfig,
    aankondigen_nu,
    beslis,
    categorieen,
    config_uit_json,
    kies_pet,
    leaderboard,
    leaderboard_regels,
    lees_pet_antwoord,
    nieuwe_pets,
    pet_prompt,
    pets_uit_wiki,
    uiterlijk,
    wielnamen,
    zoek_keuzes,
    zoek_pet,
)
from src.services.wiel_plaatje import draai_duur_s, teken_gif, verklein
from src.services.wiki_iconen import WikiIconen, haal_petpagina

log = logging.getLogger(__name__)

GEEN_MENTIONS = discord.AllowedMentions.none()
REACTIE = {GOEDGEKEURD: "✅", TWIJFEL: "🔎", AFGEKEURD: "❌", "dubbel": "♻️"}
ERNST = ("⚠️", "❌", "🔎", "♻️", "✅")
MAX_BIJLAGEN = 4
MAX_PER_DAG = 6  # screenshots per lid per etmaal: elke kost een AI-aanroep
INHALEN = timedelta(days=2)
UITBETAAL_ROL = "general"
CORRECTIE = "wiel_correctie"
BONUS = "wiel_bonus"  # eenmalig hogere prijs voor de eerstvolgende winnaar
MAX_UPLOAD = 25 * 1024 * 1024  # groter dan MAX_BESTAND verkleinen we zelf
WIKI_ELKE = timedelta(days=7)
# Iconen die op de wiki anders heten dan de pet zelf.
ICOONBESTANDEN = {"rift guardian": "Rift_guardian_(fire).png", "baby chinchompa": "Baby_chinchompa_(grey).png",
                  "gull": "Gull_(pet).png"}


def _tijd(waarde: Any) -> datetime:
    return datetime.fromisoformat(str(waarde).replace("Z", "+00:00"))


def wacht_op_eerdere(inz: dict[str, Any], ronde: dict[str, Any], open_: list[dict[str, Any]]) -> bool:
    """Ligt er bij staff nog een eerdere inzending die deze pet kan zijn? Een zonder petnaam (dubbele pet,
    AI onbereikbaar) telt mee; een screenshot zonder enige melding niet."""
    sinds = _tijd(ronde["gestart_op"])
    return any(
        sinds <= _tijd(o["created_at"]) < _tijd(inz["created_at"])
        and o.get("ronde_id") in (None, ronde["id"])
        and (o.get("ai") or {}).get("bewijs") != "geen"
        for o in open_)


def _open_wiel(rondes: list[dict[str, Any]]) -> list[OpHetWiel]:
    return [OpHetWiel(str(r["id"]), r["categorie"], r["pet"], _tijd(r["gestart_op"])) for r in rondes]


def _bronnen() -> dict[str, str]:
    return {p["naam"]: p.get("bron", "") for p in laad("pets")["pets"]}


def _onthulling(ronde: dict[str, Any]) -> str:
    intro = f"{ronde['intro']}\n" if ronde.get("intro") else ""
    return (f"{intro}🎡 Op het **{ronde['categorie']}**-wiel staat nu **{ronde['pet']}**. "
            "Veel succes met hunten!")


class KeurKnop(discord.ui.DynamicItem[discord.ui.Button],
               template=r"vvv:wiel:(?P<inzending>[0-9a-f-]{36}):(?P<keus>[0-9a-f-]{36}|af)"):
    """Staff kiest onder een 🔎-screenshot welke pet het is, of keurt af. Blijft werken na een herstart."""

    def __init__(self, inzending: str, keus: str, label: str = "Afkeuren") -> None:
        stijl = discord.ButtonStyle.danger if keus == "af" else discord.ButtonStyle.success
        super().__init__(discord.ui.Button(label=label[:80], style=stijl,
                                           custom_id=f"vvv:wiel:{inzending}:{keus}"))
        self.inzending, self.keus = inzending, keus

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: discord.ui.Button,
                             match: re.Match[str]) -> KeurKnop:
        return cls(match["inzending"], match["keus"], item.label or "Keuren")

    async def callback(self, interaction: discord.Interaction) -> None:
        cog = interaction.client.get_cog("WheelOfPets")
        if cog is not None:
            await cog.keur(interaction, self.inzending, self.keus)


class WheelOfPets(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self.iconen = WikiIconen(bot.config.wom_user_agent)
        self._slot = asyncio.Lock()         # screenshots één voor één
        self._draai_slot = asyncio.Lock()   # winnaars, draaien en het bord niet door elkaar
        self._gevuld = False
        self._bord_sleutel = ""
        self._ingehaald = False
        self._onthuld = False
        self._bord_slot = asyncio.Lock()
        self.ronde.start()

    async def cog_load(self) -> None:
        self.bot.add_dynamic_items(KeurKnop)

    def cog_unload(self) -> None:
        self.ronde.cancel()

    # ------------------------------------------------------------------ pets
    async def _pets(self) -> list[Pet]:
        if not self._gevuld:  # de vaste lijst aanvullen; wat staff aanpaste blijft staan
            await self.bot.repo.voeg_wiel_pets_toe(
                [{"naam": p["naam"], "categorie": p["categorie"]} for p in laad("pets")["pets"]])
            self._gevuld = True
        return [Pet(r["naam"], r["categorie"], bool(r["actief"])) for r in await self.bot.repo.wiel_pets()]

    async def _ververs_van_wiki(self, inst: Instellingen, nu: datetime) -> None:
        laatst = await self.bot.repo.instelling("wiel_wiki_op")
        if isinstance(laatst, str) and nu - _tijd(laatst) < WIKI_ELKE:
            return
        await self.bot.repo.zet_instelling("wiel_wiki_op", nu.isoformat())
        pagina = await haal_petpagina(self.bot.config.wom_user_agent)
        bekend = [p.naam for p in await self._pets()]
        erbij = nieuwe_pets(pets_uit_wiki(pagina or ""), bekend)
        if erbij:
            await self.bot.repo.voeg_wiel_pets_toe([{"naam": n[:60], "categorie": "PvM"} for n in erbij])
            await self.bot.log_staff(f"🐾 Nieuwe pet op de wiki, toegevoegd aan het PvM-wiel "
                                     "(bij Skilling zetten kan in het dashboard): "
                                     f"{', '.join(erbij)}", inst)

    async def _iconen(self, namen: list[str]) -> dict[str, bytes]:
        try:
            eerst = dict(enumerate(namen))
            gevonden = await self.iconen.iconen(eerst, ICOONBESTANDEN)
            rest = {i: n.capitalize() for i, n in eerst.items() if i not in gevonden and n != n.capitalize()}
            if rest:  # de wiki schrijft bv. 'Pet snakeling' met een kleine s
                gevonden |= await self.iconen.iconen(rest)
            return {namen[i]: data for i, data in gevonden.items()}
        except Exception as fout:  # iconen zijn een extraatje
            log.warning("Peticonen niet opgehaald: %s", type(fout).__name__)
            return {}

    # ------------------------------------------------------------------ draaien
    async def draai(self, categorie: str | None, aanleiding: str, door: str | None, intro: str = "",
                    winnaar: str | None = None, prijs: str | None = None, gekozen: str = "") -> list[str]:
        """Nieuwe pet op het wiel van `categorie` (leeg = alle wielen). Geeft "categorie: pet" terug.

        Het plaatsen in Discord doet `_meld_rondes`, zodat een mislukte post later opnieuw kan."""
        pets = await self._pets()
        alle = categorieen(pets, laad("pets")["categorieen"])
        if categorie:
            keus = next((c for c in alle if c.lower() == categorie.strip().lower()), None)
            if keus is None:
                raise ValueError(f"Onbekende categorie '{categorie}'. Kies uit: {', '.join(alle)}.")
            alle = [keus]
        if gekozen and len(alle) != 1:
            raise ValueError("Kies een categorie als je zelf de pet kiest.")
        uit = []
        for c in alle:
            if gekozen:  # staff bepaalt de uitslag; het wiel draait verder hetzelfde
                pet = zoek_pet(gekozen, wielnamen(pets, c))
                if pet is None:
                    raise ValueError(f"'{gekozen}' staat niet in de actieve pets van {c}.")
            else:
                pet = kies_pet(wielnamen(pets, c), await self.bot.repo.wiel_vorige_pets(c, 3))
            await self.bot.repo.wiel_nieuwe_ronde(c, pet, aanleiding, door, intro=intro or None,
                                                  winnaar=winnaar, prijs=prijs)
            uit.append(f"{c}: {pet}")
        return uit

    async def zet(self, categorie: str, pet: str, door: str) -> str:
        """Een pet zonder draaien op het wiel zetten (bv. wat er nu al op staat)."""
        namen = wielnamen(await self._pets(), categorie)
        naam = zoek_pet(pet, namen)
        if naam is None:  # bv. de boss in plaats van de pet: alleen als er één bij past
            keuzes = zoek_keuzes(pet, namen, _bronnen()) if pet.strip() else []
            naam = keuzes[0] if len(keuzes) == 1 else None
        if naam is None:
            raise ValueError(f"'{pet}' staat niet in de actieve pets van {categorie}.")
        async with self._draai_slot:
            await self.bot.repo.wiel_nieuwe_ronde(categorie, naam, "gezet", door, gemeld=True)
        return f"{categorie}: {naam} staat op het wiel."

    async def draai_en_meld(self, categorie: str | None, door: str, gekozen: str = "") -> str:
        inst = await self.bot.instellingen()
        if inst.kanaal_voor("wiel") is None:
            raise ValueError("Kies eerst het Wheel of Pets-kanaal in het dashboard (Bot > Instellingen).")
        async with self._draai_slot:
            uit = await self.draai(categorie, "staff", door, gekozen=gekozen)
            await self._meld_rondes(inst)
            await self._werk_bord_bij(inst)
        zelf = " (pet zelf gekozen)" if gekozen else ""
        await self.bot.repo.log(f"🎡 Wiel gedraaid door {door}: {', '.join(uit)}{zelf}")
        return "Gedraaid. " + ", ".join(uit)

    async def _meld_rondes(self, inst: Instellingen) -> None:
        """Het draaiende wiel voor elke nieuwe pet. Idempotent via claim_melding (les 2)."""
        kanaal = await self.bot._kanaal(inst.kanaal_voor("wiel"))
        if kanaal is None:
            return
        for r in await self.bot.repo.wiel_ongemelde_rondes():
            sleutel = f"wiel:ronde:{r['id']}"
            if not await self.bot.repo.claim_melding("wiel_ronde", sleutel):
                continue
            try:
                gif = await self._wielgif(r["categorie"], r["pet"], str(r["id"]))
            except Exception:
                await self.bot.repo.geef_claim_vrij(sleutel)
                raise
            intro = f"{r['intro']}\n" if r.get("intro") else ""
            bericht = await self.bot.stuur(
                "wiel", f"{intro}🎡 Het **{r['categorie']}**-wiel draait…", instellingen=inst,
                bestand=discord.File(io.BytesIO(gif), filename="wheel-of-pets.gif"))
            if bericht is None:
                await self.bot.repo.geef_claim_vrij(sleutel)
                continue
            await self.bot.repo.werk_wiel_ronde_bij(str(r["id"]), {"gemeld": True})
            await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)
            await asyncio.sleep(draai_duur_s() + 1)  # niet verklappen terwijl het wiel nog draait
            with contextlib.suppress(discord.HTTPException):
                await bericht.edit(content=_onthulling(r), allowed_mentions=GEEN_MENTIONS)
            try:
                await self._ruim_oude_wielen(r, bericht.channel)
            except Exception:  # opruimen mag het melden niet tegenhouden
                log.warning("Oude Wheel of Pets-wielen opruimen mislukt", exc_info=True)

    async def _ruim_oude_wielen(self, ronde: dict[str, Any], kanaal: Any) -> None:
        """Per categorie één wiel in het kanaal. Een felicitatie blijft staan, zonder wiel."""
        for oud in await self.bot.repo.wiel_vorige_rondes(ronde["categorie"], str(ronde["id"])):
            m = await self.bot.repo.wiel_ronde_bericht(str(oud["id"]))
            if not m or str(m["channel_id"]) != str(kanaal.id):
                continue
            try:
                bericht = await kanaal.fetch_message(int(m["message_id"]))
                if not oud.get("intro"):
                    await bericht.delete()
                elif bericht.attachments:
                    await bericht.edit(content=oud["intro"], attachments=[], allowed_mentions=GEEN_MENTIONS)
            except discord.NotFound:  # al met de hand verwijderd
                continue

    async def _wielgif(self, categorie: str, pet: str, zaad: str) -> bytes:
        namen = wielnamen(await self._pets(), categorie)
        if pet not in namen:
            namen = sorted([*namen, pet], key=str.lower)
        return await asyncio.to_thread(teken_gif, namen, namen.index(pet), iconen=await self._iconen(namen),
                                       kop=f"{categorie}: nu op het wiel", zaad=zaad)

    async def _corrigeer_berichten(self) -> None:
        """Eenmalige verbetering van geplaatste berichten (instelling `wiel_correctie`): een lijst met
        per bericht zijn sleutel en `ronde` (toon die pet en dat wiel) of `vervang` ([oud, nieuw])."""
        for c in await self.bot.repo.instelling(CORRECTIE) or []:
            m = await self.bot.repo.wiel_bericht(c["sleutel"])
            if not m:
                log.warning("Wheel of Pets-correctie: geen bericht bij %s", c["sleutel"])
                continue
            kanaal = self.bot.get_channel(int(m["channel_id"])) or await self.bot.fetch_channel(int(m["channel_id"]))
            bericht = await kanaal.fetch_message(int(m["message_id"]))
            if "vervang" in c:  # een bewerking pingt niemand
                await bericht.edit(content=bericht.content.replace(*c["vervang"]), allowed_mentions=GEEN_MENTIONS)
                continue
            ronde = await self.bot.repo.wiel_ronde(c["ronde"])
            intro = (await self.bot.repo.wiel_ronde(c["sleutel"].rsplit(":", 1)[-1]))["intro"]
            gif = await self._wielgif(ronde["categorie"], ronde["pet"], str(ronde["id"]))
            await bericht.edit(content=_onthulling(ronde | {"intro": intro}), allowed_mentions=GEEN_MENTIONS,
                               attachments=[discord.File(io.BytesIO(gif), filename="wheel-of-pets.gif")])
        await self.bot.repo.zet_instelling(CORRECTIE, [])

    async def _onthul_blijven_hangen(self) -> None:
        """Herstart tijdens het draaien: het bericht zegt nog "draait" en moet de uitslag krijgen."""
        for r in await self.bot.repo.wiel_open_rondes():
            m = await self.bot.repo.wiel_ronde_bericht(str(r["id"]))
            if not m:
                continue
            try:
                kanaal = (self.bot.get_channel(int(m["channel_id"]))
                          or await self.bot.fetch_channel(int(m["channel_id"])))
                bericht = await kanaal.fetch_message(int(m["message_id"]))
                if "-wiel draait" in bericht.content:
                    await bericht.edit(content=_onthulling(r), allowed_mentions=GEEN_MENTIONS)
            except discord.HTTPException as fout:
                log.warning("Wielbericht bijwerken mislukt: %s", fout)

    async def _herstel_hangende(self, inst: Instellingen, nu: datetime) -> None:
        """Geclaimd maar niet bevestigd (herstart): eerst kijken of het bericht er al staat."""
        soorten = ["wiel_ronde", "wiel_winst", "wiel_aankondiging"]
        for claim in await self.bot.repo.hangende_claims(soorten, nu, WACHT, dagen=7):
            sleutel = claim["dedupe_key"]
            ronde_id = None
            if claim["kind"] == "wiel_ronde":
                ronde = await self.bot.repo.wiel_ronde(sleutel.rsplit(":", 1)[-1])
                ronde_id = str(ronde["id"]) if ronde else None
                zoek = f"**{ronde['categorie']}**-wiel" if ronde else None
            elif claim["kind"] == "wiel_winst":
                inz = await self.bot.repo.wiel_inzending(sleutel.rsplit(":", 1)[-1])
                zoek = f"heeft **{inz['pet']}** gepakt" if inz else None
            else:
                ronde = await self.bot.repo.wiel_ronde(sleutel.rsplit(":", 1)[-1])
                zoek = f"het wiel van **{ronde['categorie']}** opnieuw" if ronde else None
            if zoek is None:
                await self.bot.repo.markeer_niet_gepost(sleutel)
                continue
            try:
                bericht = await zoek_bericht(self.bot, inst.kanaal_voor("wiel"), _tijd(claim["created_at"]), [zoek])
            except Onbekend as reden:
                if ronde_id:
                    await self.bot.repo.werk_wiel_ronde_bij(ronde_id, {"gemeld": True})
                await geef_op(self.bot, claim, "Een Wheel of Pets-bericht", reden)
                continue
            except discord.HTTPException:
                continue
            if bericht is None:
                await self.bot.repo.geef_claim_vrij(sleutel)
                continue
            if ronde_id:
                await self.bot.repo.werk_wiel_ronde_bij(ronde_id, {"gemeld": True})
            await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)

    # ------------------------------------------------------------------ winnaars
    async def _verwerk_winnaars(self, inst: Instellingen, cfg: WielConfig) -> None:
        """Goedgekeurde inzendingen: winnaar vastleggen, wiel opnieuw draaien, rol doorgeven.

        Wie het eerst inleverde wint: zolang een eerdere inzending van die ronde nog bij staff ligt,
        wacht een latere."""
        wachtend = await self.bot.repo.wiel_te_verwerken()
        if not wachtend:
            return
        open_ = await self.bot.repo.wiel_open_inzendingen()
        for inz in wachtend:
            try:  # één kapotte inzending houdt de rest en de ronde niet op
                await self._verwerk_winnaar(inz, open_, inst, cfg)
            except Exception:
                log.exception("Wheel of Pets-winst %s verwerken mislukt", inz.get("id"))

    async def _verwerk_winnaar(self, inz: dict[str, Any], open_: list[dict[str, Any]], inst: Instellingen,
                               cfg: WielConfig) -> None:
        ronde = await self.bot.repo.wiel_ronde(str(inz["ronde_id"])) if inz.get("ronde_id") else None
        if ronde is None:
            await self.bot.repo.werk_wiel_inzending_bij(str(inz["id"]), {
                "status": TWIJFEL, "reden": "Geen ronde bij deze pet; kies de pet opnieuw."})
            return
        winnaar = ronde.get("winnaar_inzending")
        if winnaar not in (None, inz["id"]):
            eerste = await self.bot.repo.wiel_inzending(str(winnaar)) or {}
            zelf = eerste.get("discord_id") == inz.get("discord_id")  # twee screenshots van dezelfde pet
            await self.bot.repo.werk_wiel_inzending_bij(str(inz["id"]), {
                "status": AFGEKEURD, "gemeld": zelf,
                "reden": "Deze pet telde al." if zelf
                else f"{ronde['pet']} was al gewonnen door iemand die eerder inleverde."})
            return
        if wacht_op_eerdere(inz, ronde, open_):
            return
        await self._ken_toe(inz, ronde, inst, cfg)

    async def _naam_van(self, inz: dict[str, Any]) -> str:
        if inz.get("member_id"):
            namen = await self.bot.repo.primaire_rsns([str(inz["member_id"])])
            if namen:
                return next(iter(namen.values()))
        return str(inz.get("rsn") or inz.get("naam") or "Onbekend")

    async def _ken_toe(self, inz: dict[str, Any], ronde: dict[str, Any], inst: Instellingen,
                       cfg: WielConfig) -> None:
        naam = discord.utils.escape_markdown(await self._naam_van(inz))
        bonus = await self.bot.repo.instelling(BONUS)
        if bonus:
            cfg = replace(cfg, prijs=str(bonus))
        win = f"🎉 **{naam}** heeft **{ronde['pet']}** gepakt"
        win += f" en wint {cfg.prijs} plus de Wheel of Pets-rank!" if cfg.prijs else " en wint de Wheel of Pets-rank!"
        # Gepakt = van het rad. Staff kan hem in het dashboard weer terugzetten.
        await self.bot.repo.zet_wiel_pet_actief(ronde["pet"], False)
        kan_draaien = wielnamen(await self._pets(), ronde["categorie"])
        if not ronde.get("geeindigd_op") and kan_draaien:
            await self.draai(ronde["categorie"], "gewonnen", None, intro=win, winnaar=str(inz["id"]),
                             prijs=cfg.prijs or None)
        else:  # het wiel draaide intussen al door (of heeft geen pets meer): los felicitatiebericht
            claim = f"wiel:winst:{inz['id']}"
            if await self.bot.repo.claim_melding("wiel_winst", claim):
                bericht = await self.bot.stuur("wiel", win, instellingen=inst)
                if bericht is None:
                    await self.bot.repo.geef_claim_vrij(claim)
                    return
                await self.bot.repo.bevestig_melding(claim, bericht.channel.id, bericht.id)
            elif not await self.bot.repo.is_bevestigd(claim):
                return  # eerst kijkt `_herstel_hangende` of het bericht er staat
            await self.bot.repo.werk_wiel_ronde_bij(str(ronde["id"]), {"winnaar_inzending": inz["id"]})
            await self.bot.repo.werk_wiel_inzending_bij(str(inz["id"]), {
                "gewonnen_op": datetime.now(timezone.utc).isoformat(), "prijs": cfg.prijs or None})
        if bonus:  # geldt alleen voor deze winnaar
            await self.bot.repo.zet_instelling(BONUS, "")
        await self._vraag_uitbetaling(inz, ronde["pet"], inst, cfg)
        await self._geef_rol(inz, ronde["categorie"], inst, cfg)
        await self.bot.repo.log(f"🐾 Wheel of Pets: {naam} won met {ronde['pet']}. Zet de rank Bob ook in-game.")

    async def _vraag_uitbetaling(self, inz: dict[str, Any], pet: str, inst: Instellingen, cfg: WielConfig) -> None:
        """Eén keer per winst: de winnaar feliciteren en General taggen. Weg zodra de prijs is afgevinkt."""
        if not cfg.prijs:
            return
        sleutel = f"wiel:uitbetaal:{inz['id']}"
        kanaal = await self.bot._kanaal(inst.kanaal_voor("wiel"))
        if kanaal is None or not await self.bot.repo.claim_melding("wiel_uitbetaal", sleutel):
            return
        rollen = [r for r in kanaal.guild.roles if r.name.casefold() == UITBETAAL_ROL]
        wie = f"<@{inz['discord_id']}>" if inz.get("discord_id") else await self._naam_van(inz)
        bij = " of ".join(r.mention for r in rollen) or "een General"
        tekst = cfg.bericht
        for merk, waarde in (("{winnaar}", wie), ("{pet}", pet), ("{prijs}", cfg.prijs), ("{general}", bij)):
            tekst = tekst.replace(merk, waarde)
        mag = discord.AllowedMentions.none() if inst.test_mode else discord.AllowedMentions(
            everyone=False, roles=rollen,
            users=[discord.Object(int(inz["discord_id"]))] if inz.get("discord_id") else False)
        try:
            bericht = await kanaal.send(tekst, allowed_mentions=mag)
        except discord.HTTPException as fout:
            await self.bot.repo.geef_claim_vrij(sleutel)
            log.error("Uitbetaalbericht versturen mislukt: %s", fout)
            return
        await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)

    async def _ruim_uitbetaalberichten(self) -> None:
        """Afgevinkt in het dashboard: het bericht over de uitbetaling mag weg."""
        for m in await self.bot.repo.wiel_uitbetaalde_berichten():
            try:
                kanaal = (self.bot.get_channel(int(m["channel_id"]))
                          or await self.bot.fetch_channel(int(m["channel_id"])))
                await (await kanaal.fetch_message(int(m["message_id"]))).delete()
            except discord.NotFound:
                pass  # al met de hand weggehaald
            except discord.HTTPException as fout:
                log.warning("Uitbetaalbericht weghalen mislukt: %s", fout)
                continue
            await self.bot.repo.bevestig_melding(m["dedupe_key"], int(m["channel_id"]), None)

    async def _geef_rol(self, inz: dict[str, Any], categorie: str, inst: Instellingen, cfg: WielConfig) -> None:
        """Per categorie één rolhouder: de laatste PvM-winnaar en de laatste Skilling-winnaar."""
        guild = self.bot.guild()
        rol_id = cfg.rol_voor(categorie)
        if inst.test_mode or guild is None or not rol_id:
            return
        rol, fout = uitdeelbare_rol(guild, rol_id, "Wheel of Pets-winnaar", inst)
        if rol is None:
            await self.bot.log_staff(f"⚠️ Wheel of Pets-rol niet gegeven: {fout}", inst, niveau="waarschuwing")
            return
        winnaar = str(inz.get("discord_id") or "")
        # Delen de categorieën één rol, dan houdt de winnaar van de andere categorie hem ook.
        houders = {d for c, d in (await self.bot.repo.wiel_laatste_winnaars()).items()
                   if c != categorie and cfg.rol_voor(c) == rol_id} | {winnaar}
        try:
            for lid in list(rol.members):
                if str(lid.id) not in houders:
                    await lid.remove_roles(rol, reason="Nieuwe Wheel of Pets-winnaar")
            if winnaar.isdigit():
                lid = guild.get_member(int(winnaar)) or await guild.fetch_member(int(winnaar))
                await lid.add_roles(rol, reason="Wheel of Pets-winnaar")
        except discord.HTTPException as fout_:
            await self.bot.log_staff(f"⚠️ Wheel of Pets-rol niet gegeven: {fout_}", inst, niveau="waarschuwing")

    # ------------------------------------------------------------------ planning en bord
    async def _planning(self, inst: Instellingen, cfg: WielConfig, nu: datetime) -> None:
        """Elk wiel heeft zijn eigen klok: die begint opnieuw zodra het wiel draait."""
        for r in await self.bot.repo.wiel_open_rondes():
            try:  # het ene wiel houdt het andere niet op
                await self._plan_ronde(r, inst, cfg, nu)
            except Exception:
                log.exception("Wheel of Pets: planning van %s mislukt", r.get("categorie"))

    async def _plan_ronde(self, r: dict[str, Any], inst: Instellingen, cfg: WielConfig, nu: datetime) -> None:
        moment = uiterlijk(_tijd(r["gestart_op"]), cfg.elke_maanden, inst.timezone)
        if moment is None:
            return
        if moment <= nu:
            claim = f"wiel:gepland:{r['id']}"
            if await self.bot.repo.claim_melding("wiel_gepland", claim, posted=False):
                try:
                    uit = await self.draai(r["categorie"], "gepland", None)
                except Exception:
                    await self.bot.repo.geef_claim_vrij(claim)
                    raise
                await self.bot.repo.log(f"🎡 Niet gehaald, wiel doorgedraaid: {', '.join(uit)}")
        elif aankondigen_nu(nu, moment, cfg.aankondig_dagen):
            sleutel = f"wiel:aankondiging:{r['id']}"
            if await self.bot.repo.claim_melding("wiel_aankondiging", sleutel):
                tekst = (f"📣 <t:{int(moment.timestamp())}:F> draait het wiel van **{r['categorie']}** opnieuw. "
                         f"Hunt je nog op **{r['pet']}**? Dan heb je tot dat moment!")
                bericht = await self.bot.stuur("wiel", tekst, instellingen=inst)
                if bericht is None:
                    await self.bot.repo.geef_claim_vrij(sleutel)
                else:
                    await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)

    async def bord_inhoud(self) -> discord.Embed:
        rondes = await self.bot.repo.wiel_open_rondes()
        cfg = config_uit_json(await self.bot.repo.instelling("wiel"))
        bonus = await self.bot.repo.instelling(BONUS)
        if bonus:
            cfg = replace(cfg, prijs=str(bonus))
        e = embed("🎡 Wheel of Pets",
                  "Je doet automatisch mee. Pak je een pet die op het wiel staat? Plaats hier je screenshot met de "
                  "pet-melding in de chat (collection log of clanchat) en je RSN in beeld."
                  + (f"\n\nTe winnen: **{cfg.prijs}** en de Wheel of Pets-rank." if cfg.prijs else ""))
        volgorde = laad("pets")["categorieen"]
        rondes = sorted(rondes, key=lambda r: volgorde.index(r["categorie"]) if r["categorie"] in volgorde else 99)
        e.add_field(name="Nu op het wiel", inline=False, value="\n".join(
            f"**{r['categorie']}**: {r['pet']} (sinds <t:{int(_tijd(r['gestart_op']).timestamp())}:d>"
            + (f", niet gehaald? draait <t:{int(tot.timestamp())}:d>"
               if (tot := uiterlijk(_tijd(r["gestart_op"]), cfg.elke_maanden)) else "") + ")"
            for r in rondes)[:1024] or "Het wiel is nog niet gedraaid.")
        winsten = await self.bot.repo.wiel_winsten()
        namen = await self.bot.repo.primaire_rsns([str(w["member_id"]) for w in winsten if w.get("member_id")])
        jagers = leaderboard(
            (str(w.get("member_id") or w.get("discord_id") or w.get("rsn")),
             discord.utils.escape_markdown(namen.get(str(w.get("member_id"))) or w.get("rsn") or w.get("naam")
                                           or "Onbekend"),
             str(w.get("pet") or "?"), _tijd(w["gewonnen_op"])) for w in winsten)
        e.add_field(name="🏆 Leaderboard", value=leaderboard_regels(jagers), inline=False)
        return e

    async def _werk_bord_bij(self, inst: Instellingen) -> None:
        """Eén overzicht, altijd onder het laatste wiel- of winnaarsbericht."""
        async with self._bord_slot:  # anders kan het twee keer geplaatst worden
            await self._zet_bord(inst)

    async def _zet_bord(self, inst: Instellingen) -> None:
        kanaal_id = inst.kanaal_voor("wiel")
        kanaal = await self.bot._kanaal(kanaal_id)
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            return
        if not await self.bot.repo.wiel_open_rondes():
            return
        e = await self.bord_inhoud()
        bord = await self.bot.repo.instelling("wiel_bord") or {}
        oud = (int(bord["bericht"]) if bord.get("kanaal") == str(kanaal_id)
               and str(bord.get("bericht") or "").isdigit() else None)
        # Een hoger bericht-id is nieuwer: staat er iets onder het overzicht, dan verhuist het.
        boven = bool(oud) and await self.bot.repo.wiel_laatste_bericht_id(str(kanaal_id)) > oud
        sleutel = f"{kanaal_id}:{e.to_dict()}"
        if sleutel == self._bord_sleutel and not boven:
            return
        if oud and not boven:
            try:
                await kanaal.get_partial_message(oud).edit(embed=e)
                self._bord_sleutel = sleutel
                return
            except discord.NotFound:
                pass
            except discord.HTTPException as fout:
                log.warning("Wheel of Pets-bord bewerken mislukt: %s", fout)
                return
        try:
            bericht = await kanaal.send(embed=e, allowed_mentions=GEEN_MENTIONS)
        except discord.HTTPException as fout:
            log.warning("Wheel of Pets-bord niet geplaatst: %s", fout)
            return
        await self.bot.repo.zet_instelling("wiel_bord", {"kanaal": str(kanaal_id), "bericht": str(bericht.id)})
        with contextlib.suppress(discord.HTTPException):
            await bericht.pin(reason="Wheel of Pets: wielen en leaderboard")
        if oud:  # pas weg als het nieuwe er staat
            with contextlib.suppress(discord.HTTPException):
                await kanaal.get_partial_message(oud).delete()
        self._bord_sleutel = sleutel

    # ------------------------------------------------------------------ screenshots
    @commands.Cog.listener()
    async def on_message(self, bericht: discord.Message) -> None:
        if bericht.author.bot or bericht.guild is None or not bericht.attachments:
            return
        inst = await self.bot.instellingen()
        if not inst.aan("wiel") or bericht.channel.id != inst.kanaal_voor("wiel"):
            return
        bijlagen = [a for a in bericht.attachments
                    if (a.content_type or "").split(";")[0] in TOEGESTANE_TYPES and a.size <= MAX_UPLOAD]
        soorten = ", ".join(f"{a.content_type} {a.size} bytes" for a in bericht.attachments)
        log.info("Wiel: screenshot %s binnen (%s)", bericht.id, soorten)
        if not bijlagen:
            with contextlib.suppress(discord.HTTPException):
                await bericht.reply("Deze kan ik niet lezen. Stuur een png, jpg of webp van maximaal 25 MB.",
                                    allowed_mentions=GEEN_MENTIONS, mention_author=False)
            return
        wiel = _open_wiel(await self.bot.repo.wiel_open_rondes())
        if not wiel:
            log.info("Wiel: screenshot %s overgeslagen, er staat niets op het wiel", bericht.id)
            return
        with contextlib.suppress(discord.HTTPException):
            await bericht.add_reaction("⏳")
        sinds = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        over = MAX_PER_DAG - await self.bot.repo.wiel_aantal_sinds(str(bericht.author.id), sinds)
        if over <= 0:
            with contextlib.suppress(discord.HTTPException):
                if self.bot.user:
                    await bericht.remove_reaction("⏳", self.bot.user)
                await bericht.reply(f"Je hebt vandaag al {MAX_PER_DAG} screenshots ingeleverd. Probeer het morgen "
                                    "weer of vraag staff.", allowed_mentions=GEEN_MENTIONS, mention_author=False)
            return
        reacties, gevraagd = set(), False
        for bijlage in bijlagen[:min(MAX_BIJLAGEN, over)]:
            reactie = await self._verwerk_bijlage(bericht, bijlage, inst, ping=not gevraagd)
            gevraagd = gevraagd or reactie == REACTIE[TWIJFEL]
            reacties.add(reactie)
        with contextlib.suppress(discord.HTTPException):
            if self.bot.user:
                await bericht.remove_reaction("⏳", self.bot.user)
            await bericht.add_reaction(min(reacties, key=ERNST.index))
        async with self._draai_slot:
            cfg = config_uit_json(await self.bot.repo.instelling("wiel"))
            await self._verwerk_winnaars(inst, cfg)
            await self._meld_rondes(inst)
            await self._werk_bord_bij(inst)

    async def _haal_in(self, inst: Instellingen, nu: datetime) -> None:
        """Na een herstart: screenshots waar nog geen reactie van de bot onder staat alsnog beoordelen."""
        kanaal = await self.bot._kanaal(inst.kanaal_voor("wiel"))
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            return
        gemist = [m async for m in kanaal.history(after=nu - INHALEN, oldest_first=True, limit=200)
                  if not m.author.bot and m.attachments
                  and not any(r.me and str(r.emoji) != "⏳" for r in m.reactions)]
        self._ingehaald = True  # pas na het ophalen: lukt dat niet, dan volgt een nieuwe poging
        for m in gemist:
            await self.on_message(m)

    async def _verwerk_bijlage(self, bericht: discord.Message, bijlage: discord.Attachment,
                               inst: Instellingen, ping: bool = True) -> str:
        inzending_id = None
        try:
            async with self._slot:
                data = await bijlage.read()
                mime = (bijlage.content_type or "image/png").split(";")[0]
                lid = await self.bot.repo.lid_op_discord(str(bericht.author.id))
                hash_ = hashlib.sha256(data).hexdigest()
                rij = await self.bot.repo.maak_wiel_inzending({
                    "status": "nieuw", "discord_id": str(bericht.author.id),
                    "member_id": str(lid["id"]) if lid else None, "naam": bericht.author.display_name[:80],
                    "hash": hash_, "channel_id": str(bericht.channel.id), "message_id": str(bericht.id),
                    "created_at": bericht.created_at.isoformat()})
                if rij is None:
                    return REACTIE["dubbel"]
                inzending_id = str(rij["id"])
                if len(data) > MAX_BESTAND:  # de hash hierboven blijft die van het origineel
                    kleiner = await asyncio.to_thread(verklein, data, MAX_BESTAND)
                    if kleiner is None:
                        raise ValueError("screenshot niet te verkleinen")
                    data, mime = kleiner
                pad = f"wiel/{inzending_id}.{mime.split('/')[-1]}"
                opgeslagen = await self.bot.repo.upload_screenshot(pad, data, mime)
                wiel = _open_wiel(await self.bot.repo.wiel_open_rondes())
                antwoord = await self.bot.gemini.lees_afbeelding("wiel", data, mime,
                                                                 pet_prompt([w.pet for w in wiel]), max_tokens=300)
                lezing = lees_pet_antwoord(antwoord)
                rsns = [normaliseer_rsn(a["rsn"]) for a in (lid or {}).get("member_accounts") or [] if a.get("rsn")]
                besluit = beslis(lezing, wiel, rsns)
                if (besluit.status != AFGEKEURD
                        and await self.bot.repo.wiel_hash_bij_ander(hash_, str(bericht.author.id))):
                    besluit = PetBesluit(TWIJFEL, "Iemand anders leverde deze screenshot ook in.", besluit.ronde)
                velden: dict[str, Any] = {
                    "status": besluit.status, "reden": besluit.reden[:300],
                    "ronde_id": besluit.ronde.ronde_id if besluit.ronde else None,
                    "pet": besluit.ronde.pet if besluit.ronde else (lezing.pet[:60] if lezing else None),
                    "rsn": lezing.rsn or None if lezing else None,
                    "ai": lezing.__dict__ if lezing else None,
                    "bestand": pad if opgeslagen else None,
                }
                if besluit.status != TWIJFEL:
                    velden |= {"beoordeeld_door": "AI", "beoordeeld_op": datetime.now(timezone.utc).isoformat()}
                await self.bot.repo.werk_wiel_inzending_bij(inzending_id, velden)
            if besluit.status == AFGEKEURD:
                await bericht.reply(f"❌ Telt niet: {besluit.reden}", allowed_mentions=GEEN_MENTIONS,
                                    mention_author=False)
            if besluit.status == TWIJFEL and ping:
                await self._vraag_staff(bericht, inzending_id, besluit.reden, wiel, inst)
            return REACTIE[besluit.status]
        except Exception:
            log.exception("Pet-screenshot verwerken mislukt")
            with contextlib.suppress(Exception):
                if inzending_id:  # nooit op 'nieuw' laten staan: dat houdt latere winnaars tegen
                    await self.bot.repo.werk_wiel_inzending_bij(inzending_id, {
                        "status": TWIJFEL, "reden": "Verwerken mislukt; staff kijkt ernaar."})
                await bericht.reply("⚠️ Er ging iets mis bij het verwerken. Staff kijkt ernaar in het dashboard.",
                                    allowed_mentions=GEEN_MENTIONS, mention_author=False)
            return "⚠️"

    async def _vraag_staff(self, bericht: discord.Message, inzending_id: str, reden: str, wiel: list[OpHetWiel],
                           inst: Instellingen) -> None:
        view = discord.ui.View(timeout=None)
        for w in wiel[:24]:
            view.add_item(KeurKnop(inzending_id, w.ronde_id, f"{w.pet} goedkeuren"))
        view.add_item(KeurKnop(inzending_id, "af"))
        drempel = staffdrempel(bericht.guild, inst) if bericht.guild else None  # standaard Captain
        rol_id = inst.staff_role_id or (drempel.id if drempel and not drempel.is_default() else None)
        pingen = bool(rol_id) and not inst.test_mode
        rol = f"<@&{rol_id}> " if pingen else "Staff, "
        # Alleen de staffrol: in `reden` staat tekst uit de screenshot.
        await bericht.reply(f"🔎 {rol}kijk even mee: {reden}"[:1900], view=view, mention_author=False,
                            allowed_mentions=discord.AllowedMentions(
                                users=False, everyone=False, roles=[discord.Object(rol_id)] if pingen else False))

    async def keur(self, interaction: discord.Interaction, inzending_id: str, keus: str) -> None:
        inst = await self.bot.instellingen()
        if not isinstance(interaction.user, discord.Member) or not is_staff(interaction.user, inst):
            await interaction.response.send_message("Alleen staff kan keuren.", ephemeral=True)
            return
        await interaction.response.defer()
        door = interaction.user.display_name
        velden: dict[str, Any] = {"beoordeeld_door": f"discord:{door}",
                                  "beoordeeld_op": datetime.now(timezone.utc).isoformat()}
        if keus == "af":
            velden |= {"status": AFGEKEURD, "reden": f"Afgekeurd door staff ({door})."}
        else:
            ronde = await self.bot.repo.wiel_ronde(keus)
            if ronde is None or ronde.get("winnaar_inzending"):
                await interaction.followup.send("Deze pet is intussen al gewonnen.", ephemeral=True)
                return
            velden |= {"status": GOEDGEKEURD, "ronde_id": keus, "pet": ronde["pet"],
                       "reden": f"Goedgekeurd door staff ({door})."}
        if not await self.bot.repo.werk_wiel_inzending_bij(inzending_id, velden, alleen_status=(TWIJFEL,)):
            await interaction.followup.send("Deze screenshot is al beoordeeld.", ephemeral=True)
            return
        teken = REACTIE[velden["status"]]
        with contextlib.suppress(discord.HTTPException):
            await interaction.message.edit(content=f"{teken} {velden['reden']}", view=None,
                                           allowed_mentions=GEEN_MENTIONS)
        await self._reageer(await self.bot.repo.wiel_inzending(inzending_id), meld_reden=False)
        async with self._draai_slot:
            cfg = config_uit_json(await self.bot.repo.instelling("wiel"))
            await self._verwerk_winnaars(inst, cfg)
            await self._meld_rondes(inst)
            await self._werk_bord_bij(inst)

    async def _reageer(self, inz: dict[str, Any] | None, *, meld_reden: bool) -> None:
        """De reactie onder de screenshot aanpassen na een besluit van staff."""
        if not inz or not inz.get("channel_id") or not inz.get("message_id") or inz.get("status") not in REACTIE:
            return
        kanaal = await self.bot._kanaal(int(inz["channel_id"]))
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            return
        bericht = kanaal.get_partial_message(int(inz["message_id"]))
        with contextlib.suppress(discord.HTTPException):
            if self.bot.user:
                for oud in (REACTIE[TWIJFEL], REACTIE[GOEDGEKEURD], REACTIE[AFGEKEURD]):
                    if oud != REACTIE[inz["status"]]:
                        await bericht.remove_reaction(oud, self.bot.user)
            await bericht.add_reaction(REACTIE[inz["status"]])
            if meld_reden and inz["status"] == AFGEKEURD:
                await bericht.reply(f"❌ Telt niet: {inz.get('reden') or 'afgekeurd door staff.'}",
                                    allowed_mentions=GEEN_MENTIONS, mention_author=False)

    async def _meld_dashboardbesluiten(self) -> None:
        for inz in await self.bot.repo.wiel_ongemelde_besluiten():
            await self.bot.repo.werk_wiel_inzending_bij(str(inz["id"]), {"gemeld": True})
            await self._reageer(inz, meld_reden=True)

    # ------------------------------------------------------------------ ronde
    @tasks.loop(minutes=1)
    async def ronde(self) -> None:
        try:
            inst = await self.bot.instellingen()
            if not inst.aan("wiel") or inst.kanaal_voor("wiel") is None:
                return
            await self._ruim_uitbetaalberichten()
            try:  # mislukt het, dan de volgende minuut opnieuw; de rest gaat door
                await self._corrigeer_berichten()
            except Exception:
                log.exception("Wheel of Pets-correctie mislukt")
            nu = datetime.now(timezone.utc)
            await self._ververs_van_wiki(inst, nu)
            cfg = config_uit_json(await self.bot.repo.instelling("wiel"))
            async with self._draai_slot:
                await self.bot.repo.wiel_ruim_hangende_op((nu - timedelta(minutes=10)).isoformat())
                await self._herstel_hangende(inst, nu)
            if not self._onthuld:  # na een herstart, één keer
                async with self._draai_slot:
                    await self._onthul_blijven_hangen()
                self._onthuld = True
            if not self._ingehaald:  # buiten het slot: on_message pakt het zelf
                await self._haal_in(inst, nu)
            async with self._draai_slot:
                await self._verwerk_winnaars(inst, cfg)
                await self._meld_dashboardbesluiten()
                await self._meld_rondes(inst)
                await self._planning(inst, cfg, nu)
                await self._meld_rondes(inst)
                await self._werk_bord_bij(inst)
        except Exception:
            log.exception("Wheel of Pets-ronde mislukt")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    # ------------------------------------------------------------------ commando's
    @commands.hybrid_group(name="wopets", aliases=["wheelofpets", "wiel"], fallback="stand",
                           description="Wheel of Pets: wat staat erop en wie voert de lijst aan",
                           invoke_without_command=True)
    async def wopets(self, ctx: commands.Context) -> None:
        await ctx.send(embed=await self.bord_inhoud(), ephemeral=True, allowed_mentions=GEEN_MENTIONS)

    @wopets.command(name="draai", description="(Staff) Draai een wiel, of alle wielen")
    @staff
    @app_commands.describe(categorie="PvM of Skilling; leeg = beide wielen")
    async def wopets_draai(self, ctx: commands.Context, categorie: str | None = None, *, pet: str = "") -> None:
        await ctx.defer(ephemeral=True)
        try:
            tekst = await self.draai_en_meld(categorie, ctx.author.display_name, pet)
        except ValueError as fout:
            tekst = str(fout)
        await ctx.send(tekst, ephemeral=True)

    @wopets.command(name="zet", description="(Staff) Zet een pet op het wiel zonder te draaien")
    @staff
    async def wopets_zet(self, ctx: commands.Context, categorie: str, *, pet: str) -> None:
        await ctx.defer(ephemeral=True)
        try:
            alle = categorieen(await self._pets(), laad("pets")["categorieen"])
            gekozen = next((c for c in alle if c.lower() == categorie.lower()), categorie)
            tekst = await self.zet(gekozen, pet, ctx.author.display_name)
        except ValueError as fout:
            tekst = str(fout)
        await ctx.send(tekst, ephemeral=True)

    @wopets.command(name="lees", description="(Staff) Lees een eerder geplaatste pet-screenshot alsnog")
    @staff
    async def wopets_lees(self, ctx: commands.Context, bericht: str) -> None:
        await ctx.defer(ephemeral=True)
        inst = await self.bot.instellingen()
        kanaal = await self.bot._kanaal(inst.kanaal_voor("wiel"))
        gevonden = None
        nummer = re.search(r"(\d{15,25})/?$", bericht.strip())  # berichtlink of bericht-id
        if nummer and isinstance(kanaal, discord.TextChannel | discord.Thread):
            with contextlib.suppress(discord.HTTPException):
                gevonden = await kanaal.fetch_message(int(nummer.group(1)))
        if gevonden is None or gevonden.author.bot or not gevonden.attachments:
            await ctx.send("Geef de link van een bericht met screenshot uit het wielkanaal "
                           "(rechtsklik op het bericht, Berichtlink kopiëren).", ephemeral=True)
            return
        await self.on_message(gevonden)
        await ctx.send("Gelezen. De uitkomst staat onder het bericht.", ephemeral=True)

    @wopets_draai.autocomplete("categorie")
    @wopets_zet.autocomplete("categorie")
    async def _vul_categorie(self, interaction: discord.Interaction, huidig: str) -> list[app_commands.Choice[str]]:
        alle = categorieen(await self._pets(), laad("pets")["categorieen"])
        return [app_commands.Choice(name=c, value=c) for c in alle if huidig.lower() in c.lower()][:25]

    @wopets_draai.autocomplete("pet")
    @wopets_zet.autocomplete("pet")
    async def _vul_pet(self, interaction: discord.Interaction, huidig: str) -> list[app_commands.Choice[str]]:
        pets = await self._pets()
        categorie = str(getattr(interaction.namespace, "categorie", "") or "").lower()
        namen = [p.naam for p in pets if p.actief and (not categorie or p.categorie.lower() == categorie)]
        bronnen = _bronnen()
        return [app_commands.Choice(name=f"{n} ({bronnen[n]})"[:100] if bronnen.get(n) else n, value=n)
                for n in zoek_keuzes(huidig, namen, bronnen)[:25]]


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(WheelOfPets(bot))
