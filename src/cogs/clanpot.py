"""De clanpot in Discord. Regels: `services/clanpot_engine.py`, overzicht: dashboard Events > Clanpot.

Zo min mogelijk berichten (les 19): onder een screenshot komt alleen een reactie (✅ geteld, 🔎 staff kijkt
in het dashboard, ♻️ al ingeleverd).

Berichten over de stand gaan vanzelf (`_meld`): bij een donatie komt er een nieuw bericht met de laatste vijf en
gaat het vorige weg, een afgevinkte uitkering krijgt een eigen bericht. De knop in het dashboard is reserve.

Daarnaast leest de bot de coffer-meldingen die de clanchatbrug in #ingame zet: een storting telt mee, een opname
schuift naar het deel van wie het pakt. Daar reageert hij niet op.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

import discord
from discord.ext import commands, tasks

from src.bot.vvv_bot import VvvBot
from src.services.bingo_service import MAX_BESTAND, TOEGESTANE_TYPES
from src.services.clanpot_engine import (
    GENEGEERD,
    GETELD,
    PROMPT,
    SPEL,
    TWIJFEL,
    Besluit,
    CofferRegel,
    beslis,
    beslis_coffer,
    donatiebericht,
    lees_antwoord,
    lees_coffer,
    tegenhangers,
    uitkeringbericht,
)
from src.services.event_engine import lokale_datum
from src.services.instellingen import Instellingen
from src.services.osrs import normaliseer_rsn
from src.services.wiel_plaatje import verklein

log = logging.getLogger(__name__)

GEEN_MENTIONS = discord.AllowedMentions.none()
REACTIE = {GETELD: "✅", TWIJFEL: "🔎", "dubbel": "♻️"}
ERNST = ("⚠️", "🔎", "♻️", "✅")
MAX_BIJLAGEN = 4
MAX_PER_DAG = 10  # screenshots per persoon per etmaal: elke kost een AI-aanroep
MAX_UPLOAD = 25 * 1024 * 1024
INHALEN = timedelta(days=2)
DUBBEL_BINNEN = timedelta(minutes=10)
ZELFDE_MELDING = timedelta(minutes=2)  # meerdere leden kunnen dezelfde clanchat doorsturen
ELDERS_BINNEN = timedelta(days=1)
# Even wachten: een verkeerd afgevinkte prijs is dan nog terug te draaien, en meer winnaars komen in één bericht.
UITKERING_WACHT = timedelta(minutes=2)
DONATIEBERICHT = "clanpot_donatiebericht"  # {"bericht"}: wordt bij de volgende donatie vervangen


def _coffer_regels(bericht: discord.Message) -> list[tuple[CofferRegel, str]]:
    """Cofferregels in een bericht van de chatbrug, elk met de naam van wie er aan het woord is."""
    blokken = [(bericht.content, bericht.author.display_name)]
    blokken += [(e.description, (e.author.name if e.author else None) or bericht.author.display_name)
                for e in bericht.embeds]
    uit = []
    for tekst, afzender in blokken:
        for regel in (tekst or "").splitlines():
            if gevonden := lees_coffer(regel):
                uit.append((gevonden, gevonden.spreker or afzender or ""))
    return uit


def _bijlagen(bericht: discord.Message) -> list[discord.Attachment]:
    return [a for a in bericht.attachments
            if (a.content_type or "").split(";")[0] in TOEGESTANE_TYPES and a.size <= MAX_UPLOAD]


class Clanpot(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self._slot = asyncio.Lock()  # één voor één, zodat de dubbelcheck klopt
        self._meld_slot = asyncio.Lock()  # knop en ronde niet tegelijk, anders staat iets er twee keer
        self._ingehaald = False
        self._coffer_ingehaald = False
        self.ronde.start()

    def cog_unload(self) -> None:
        self.ronde.cancel()

    # ------------------------------------------------------------------ screenshots
    @commands.Cog.listener()
    async def on_message(self, bericht: discord.Message) -> None:
        if bericht.guild is None:
            return
        # De clanchat komt via een bot of webhook binnen: wat iemand zelf in Discord typt telt niet.
        if bericht.author.bot or bericht.webhook_id:
            if regels := _coffer_regels(bericht):
                await self._verwerk_coffer(bericht, regels)
            else:
                await self._meld_onleesbaar(bericht)
            return
        if not bericht.attachments:
            return
        inst = await self.bot.instellingen()
        # Bewust het echte kanaal en niet `kanaal_voor`: in testmodus delen alle functies het testkanaal.
        if not inst.aan("clanpot") or bericht.channel.id != inst.kanalen.get("clanpot"):
            return
        bijlagen = _bijlagen(bericht)
        if not bijlagen:
            return
        sinds = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        over = MAX_PER_DAG - await self.bot.repo.clanpot_aantal_sinds(str(bericht.author.id), sinds)
        if over <= 0:
            log.info("Clanpot: daggrens bereikt, screenshot %s overgeslagen", bericht.id)
            return
        reacties = set()
        for bijlage in bijlagen[:min(MAX_BIJLAGEN, over)]:
            reactie = await self._verwerk(bericht, bijlage)
            if reactie:
                reacties.add(reactie)
        if reacties:
            with contextlib.suppress(discord.HTTPException):
                await bericht.add_reaction(min(reacties, key=ERNST.index))

    async def _meld_onleesbaar(self, bericht: discord.Message) -> None:
        """Een bericht in #ingame over de coffer dat niet herkend wordt: de ruwe tekst in het log."""
        ruw = " | ".join([bericht.content or "", *(str(e.to_dict()) for e in bericht.embeds)])
        if "coffer" not in ruw.lower():
            return
        if bericht.channel.id == (await self.bot.instellingen()).kanalen.get("ingame"):
            log.warning("Coffermelding niet herkend (bericht %s): %s", bericht.id, ascii(ruw[:300]))

    async def _verwerk_coffer(self, bericht: discord.Message, regels: list[tuple[CofferRegel, str]]) -> None:
        inst = await self.bot.instellingen()
        if not inst.aan("clanpot") or bericht.channel.id != inst.kanalen.get("ingame"):
            return
        try:
            async with self._slot:
                namen = [normaliseer_rsn(n) for regel, spreker in regels for n in (regel.naam, spreker)]
                leden = await self.bot.repo.leden_op_rsns(list(dict.fromkeys(n for n in namen if n)))
                for regel, spreker in regels:
                    await self._boek_coffer(bericht, regel, spreker, leden)
        except Exception:
            log.exception("Coffermelding verwerken mislukt")

    async def _boek_coffer(self, bericht: discord.Message, regel: CofferRegel, spreker: str,
                           leden: dict[str, Any]) -> None:
        if regel.opname:
            await self._boek_opname(bericht, regel, spreker, leden)
            return
        naam = normaliseer_rsn(regel.naam)
        hash_ = f"{SPEL}{naam}:{regel.bedrag}"
        toen = bericht.created_at
        zelfde = await self.bot.repo.clanpot_donaties_van(regel.bedrag, (toen - ELDERS_BINNEN).isoformat())
        if any(r["hash"] == hash_ and r["status"] != GENEGEERD
        and abs(datetime.fromisoformat(r["created_at"]) - toen) <= ZELFDE_MELDING
               for r in zelfde):
            return  # dezelfde melding, nog een keer doorgestuurd
        dubbel_van, lijkt = tegenhangers(zelfde, spel=True, naam=naam, toen=toen, sleutel=normaliseer_rsn)
        besluit = beslis_coffer(
            regel.bedrag, naam_is_lid=naam in leden, spreker_is_lid=normaliseer_rsn(spreker) in leden,
            elders=lijkt, al_geteld=dubbel_van is not None)
        await self.bot.repo.maak_clanpot_mutatie({
            **self._velden(besluit), "bedrag": regel.bedrag, "soort": "donatie", "wie": regel.naam,
            "door": "spel" if besluit.status == GETELD else None, "channel_id": str(bericht.channel.id),
            "message_id": str(bericht.id), "hash": hash_, "created_at": toen.isoformat(),
            "ai": {"afzender": spreker[:80]} | ({"dubbel_van": dubbel_van} if dubbel_van else {})})

    async def _boek_opname(self, bericht: discord.Message, regel: CofferRegel, spreker: str,
                           leden: dict[str, Any]) -> None:
        """Uit de coffer gehaald is niet uitgekeerd: het schuift naar het deel van wie het pakt."""
        naam = normaliseer_rsn(regel.naam)
        lid = leden.get(naam)
        if lid is None or normaliseer_rsn(spreker) in leden:
            log.warning("Coffer-opname niet geboekt (bericht %s): onbekende naam of zelf getypt", bericht.id)
            return
        hash_ = f"{SPEL}uit:{naam}:{regel.bedrag}"
        toen = bericht.created_at
        eerder = await self.bot.repo.clanpot_tijden_van(f"{hash_}:naar", (toen - ZELFDE_MELDING).isoformat())
        if any(abs(datetime.fromisoformat(t) - toen) <= ZELFDE_MELDING for t in eerder):
            return
        houder = next((a["rsn"] for a in lid.get("member_accounts") or [] if a.get("is_primary")), regel.naam)
        basis = {"soort": "correctie", "status": GETELD, "door": "spel", "wie": regel.naam,
                 "reden": f"Uit de coffer gehaald door {regel.naam}", "channel_id": str(bericht.channel.id),
                 "message_id": str(bericht.id), "created_at": toen.isoformat()}
        await self.bot.repo.maak_clanpot_verschuiving([
            {**basis, "bedrag": -regel.bedrag, "houder": None, "hash": f"{hash_}:van"},
            {**basis, "bedrag": regel.bedrag, "houder": houder, "hash": f"{hash_}:naar"}])

    async def _lid_rsn(self, naam: str) -> str | None:
        """De RSN zoals hij in de ledenlijst staat, of None als dit geen lid is."""
        sleutel = normaliseer_rsn(naam)
        if not sleutel:
            return None
        lid = (await self.bot.repo.leden_op_rsns([sleutel])).get(sleutel)
        accounts = (lid or {}).get("member_accounts") or []
        return next((a["rsn"] for a in accounts if normaliseer_rsn(a["rsn"]) == sleutel), naam if lid else None)

    async def _verwerk(self, bericht: discord.Message, bijlage: discord.Attachment) -> str | None:
        mutatie_id = None
        try:
            async with self._slot:
                data = await bijlage.read()
                mime = (bijlage.content_type or "image/png").split(";")[0]
                hash_ = hashlib.sha256(data).hexdigest()
                lid = await self.bot.repo.lid_op_discord(str(bericht.author.id))
                rsn = next((a["rsn"] for a in (lid or {}).get("member_accounts") or [] if a.get("is_primary")), None)
                # Voorlopig wie de screenshot plaatst; staat er een RSN van een lid in beeld, dan gaat die voor.
                wie = str(rsn or bericht.author.display_name)[:80]
                rij = await self.bot.repo.maak_clanpot_mutatie({
                    "status": "nieuw", "soort": "donatie", "wie": wie, "discord_id": str(bericht.author.id),
                    "channel_id": str(bericht.channel.id), "message_id": str(bericht.id), "hash": hash_,
                    "created_at": bericht.created_at.isoformat()})
                if rij is None:
                    return None  # dit bericht was al ingelezen
                mutatie_id = str(rij["id"])
                if await self.bot.repo.clanpot_hash_bekend(hash_, mutatie_id):
                    await self.bot.repo.werk_clanpot_bij(mutatie_id, {
                        "status": GENEGEERD, "reden": "Deze screenshot is al eens ingeleverd."})
                    return REACTIE["dubbel"]
                if len(data) > MAX_BESTAND:
                    kleiner = await asyncio.to_thread(verklein, data, MAX_BESTAND)
                    if kleiner is None:
                        raise ValueError("screenshot niet te verkleinen")
                    data, mime = kleiner
                pad = f"clanpot/{mutatie_id}.{mime.split('/')[-1]}"
                opgeslagen = await self.bot.repo.upload_screenshot(pad, data, mime)
                antwoord = await self.bot.gemini.lees_afbeelding("clanpot", data, mime, PROMPT, max_tokens=200)
                lezing = lees_antwoord(antwoord)
                in_beeld = await self._lid_rsn(lezing.van) if lezing else None
                wie = in_beeld or wie
                recent = await self.bot.repo.clanpot_recente_donaties(
                    (bericht.created_at - DUBBEL_BINNEN).isoformat())
                besluit = beslis(lezing, recent, lid=in_beeld is not None)
                dubbel_van = None
                if lezing and lezing.soort == "donatie" and lezing.bedrag:
                    zelfde = await self.bot.repo.clanpot_donaties_van(
                        lezing.bedrag, (bericht.created_at - ELDERS_BINNEN).isoformat())
                    zelfde = [r for r in zelfde if str(r["id"]) != mutatie_id]
                    dubbel_van, lijkt = tegenhangers(zelfde, spel=False, naam=normaliseer_rsn(wie),
                                                     toen=bericht.created_at, sleutel=normaliseer_rsn)
                    if dubbel_van:
                        besluit = Besluit(GENEGEERD, "Deze storting is al uit de coffer-melding geteld.")
                    elif lijkt and besluit.status == GETELD:
                        besluit = Besluit(TWIJFEL, "Lijkt op een coffer-melding met dit bedrag. Dubbel?")
                velden = self._velden(besluit)
                if dubbel_van:
                    velden["bedrag"] = lezing.bedrag
                ai = dict(lezing.__dict__) if lezing else {}
                if dubbel_van:
                    ai["dubbel_van"] = dubbel_van
                velden |= {"wie": wie, "bestand": pad if opgeslagen else None, "ai": ai or None}
                # Bij een twijfelachtige donatie staat het bedrag alvast klaar; een saldo of uitkering nooit,
                # anders telt één klik de hele pot er nog eens bij.
                if besluit.status == TWIJFEL and lezing and lezing.soort == "donatie" and lezing.bedrag:
                    velden["bedrag"] = lezing.bedrag
                await self.bot.repo.werk_clanpot_bij(mutatie_id, velden)
            return REACTIE.get(besluit.status)
        except Exception:
            log.exception("Clanpot-screenshot verwerken mislukt")
            with contextlib.suppress(Exception):
                if mutatie_id:
                    await self.bot.repo.werk_clanpot_bij(mutatie_id, {
                        "status": TWIJFEL, "reden": "Verwerken mislukt; kijk de screenshot na."})
            return "⚠️"

    @staticmethod
    def _velden(besluit: Besluit) -> dict[str, Any]:
        return {"status": besluit.status, "reden": besluit.reden[:200], "bedrag": besluit.bedrag,
                "door": "AI" if besluit.status == GETELD else None}

    # ------------------------------------------------------------------ vanuit het dashboard
    async def plaats(self, payload: dict[str, Any], inst: Instellingen) -> str:
        """Een update over de clanpot plaatsen; de tekst heeft staff in het dashboard gezien."""
        tekst = str(payload.get("tekst") or "").strip()
        if not tekst:
            raise RuntimeError("geen tekst om te plaatsen")
        async with self._meld_slot:
            return await self._plaats(payload, tekst, inst)

    async def _plaats(self, payload: dict[str, Any], tekst: str, inst: Instellingen) -> str:
        bericht = await self.bot.stuur("clanpot", tekst[:1900], instellingen=inst)
        if bericht is None:
            raise RuntimeError("kies eerst het spaarpot-kanaal in het dashboard (Bot > Instellingen)")
        # In testmodus stond het alleen in #test: het voorstel blijft dan klaarstaan.
        if (mutatie_id := str(payload.get("mutatie_id") or "")) and not inst.test_mode:
            try:  # het bericht staat er al: een fout hier mag niet tot nog eens posten leiden
                await self.bot.repo.werk_clanpot_bij(
                    mutatie_id, {"gemeld_op": datetime.now(timezone.utc).isoformat()})
            except Exception:
                log.exception("Clanpot: uitkering niet als gemeld gemarkeerd")
        if (donaties := payload.get("donatie_ids")) and not inst.test_mode:
            try:  # idem
                await self.bot.repo.meld_clanpot_donaties(
                    [str(i) for i in donaties], datetime.now(timezone.utc).isoformat())
            except Exception:
                log.exception("Clanpot: donaties niet als gemeld gemarkeerd")
        return f"Geplaatst in #{getattr(bericht.channel, 'name', 'spaarpot')}."

    # ------------------------------------------------------------------ berichten vanzelf
    async def _meld(self, inst: Instellingen, nu: datetime) -> None:
        # In testmodus niets: anders zijn stortingen "gemeld" terwijl de clan ze nooit zag.
        if inst.test_mode or inst.kanalen.get("clanpot") is None:
            return
        vanaf = await self.bot.repo.instelling("clanpot_auto_vanaf")
        if not isinstance(vanaf, str) or not vanaf:
            await self.bot.repo.zet_instelling("clanpot_auto_vanaf", nu.isoformat())
            return
        async with self._meld_slot:
            open_ = await self.bot.repo.clanpot_te_melden(vanaf)
            if donaties := [r for r in open_ if r["soort"] == "donatie"]:
                await self._meld_donaties(inst, donaties, nu)
            uitkeringen = [r for r in open_ if r["soort"] == "uitkering"]
            if uitkeringen and nu - datetime.fromisoformat(uitkeringen[0]["created_at"]) >= UITKERING_WACHT:
                await self._meld_uitkeringen(inst, uitkeringen, nu)

    async def _meld_donaties(self, inst: Instellingen, nieuw: list[dict[str, Any]], nu: datetime) -> None:
        laatste = [(lokale_datum(datetime.fromisoformat(r["created_at"])), r["wie"], int(r["bedrag"]))
                   for r in await self.bot.repo.clanpot_laatste_donaties()]
        tekst = donatiebericht(await self.bot.repo.clanpot_stand(), laatste)
        vorige = (await self.bot.repo.instelling(DONATIEBERICHT) or {}).get("bericht")
        bericht = await self.bot.stuur("clanpot", tekst, instellingen=inst)
        if bericht is None:
            return
        await self.bot.repo.zet_instelling(DONATIEBERICHT, {"bericht": str(bericht.id)})
        await self.bot.repo.meld_clanpot_donaties([str(r["id"]) for r in nieuw], nu.isoformat())
        if vorige:  # pas na het nieuwe, zodat er altijd een staat
            await self._verwijder_bericht(inst, int(vorige))

    async def _verwijder_bericht(self, inst: Instellingen, bericht_id: int) -> None:
        kanaal = await self.bot._kanaal(inst.kanalen.get("clanpot"))
        if kanaal is None:
            return
        try:
            await (await kanaal.fetch_message(bericht_id)).delete()
        except discord.NotFound:
            pass  # staff had het al weggehaald
        except discord.HTTPException as fout:
            log.warning("Clanpot: vorig donatiebericht niet verwijderd: %s", fout)

    async def _meld_uitkeringen(self, inst: Instellingen, rijen: list[dict[str, Any]], nu: datetime) -> None:
        tekst = uitkeringbericht(rijen, await self.bot.repo.clanpot_stand())
        if await self.bot.stuur("clanpot", tekst, instellingen=inst) is None:
            return
        for r in rijen:
            await self.bot.repo.werk_clanpot_bij(str(r["id"]), {"gemeld_op": nu.isoformat()})
    # ------------------------------------------------------------------ ronde
    async def _haal_in(self, inst: Instellingen, nu: datetime) -> None:
        """Na een herstart: gemiste screenshots. Nooit van vóór het aanzetten, die zitten al in de beginstand."""
        kanaal = await self.bot._kanaal(inst.kanalen.get("clanpot"))
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            return
        vanaf = await self.bot.repo.instelling("clanpot_vanaf")
        if not isinstance(vanaf, str) or not vanaf:
            await self.bot.repo.zet_instelling("clanpot_vanaf", nu.isoformat())
            self._ingehaald = True
            return
        sinds = max(nu - INHALEN, datetime.fromisoformat(vanaf))
        berichten = [m async for m in kanaal.history(after=sinds, oldest_first=True, limit=200)
                     if not m.author.bot and _bijlagen(m)]
        self._ingehaald = True
        if berichten:
            bekend = await self.bot.repo.clanpot_ingelezen([str(m.id) for m in berichten])
            for m in berichten:
                if str(m.id) not in bekend:
                    await self.on_message(m)

    async def _haal_coffer_in(self, inst: Instellingen, nu: datetime) -> None:
        """Na een herstart: gemiste coffermeldingen, nooit van vóór het aanzetten."""
        kanaal = await self.bot._kanaal(inst.kanalen.get("ingame"))
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            return
        vanaf = await self.bot.repo.instelling("clanpot_ingame_vanaf")
        if not isinstance(vanaf, str) or not vanaf:
            await self.bot.repo.zet_instelling("clanpot_ingame_vanaf", nu.isoformat())
            self._coffer_ingehaald = True
            return
        sinds = max(nu - INHALEN, datetime.fromisoformat(vanaf))
        berichten = []
        async for m in kanaal.history(after=sinds, oldest_first=True, limit=None):
            if not (m.author.bot or m.webhook_id):
                continue
            if regels := _coffer_regels(m):
                berichten.append((m, regels))
            else:
                await self._meld_onleesbaar(m)
        self._coffer_ingehaald = True
        log.info("Clanpot: %s coffermelding(en) gevonden sinds %s", len(berichten), sinds.isoformat())
        if berichten:
            bekend = await self.bot.repo.clanpot_ingelezen([str(m.id) for m, _ in berichten])
            for m, regels in berichten:
                if str(m.id) not in bekend:
                    await self._verwerk_coffer(m, regels)

    async def _werk_reacties_bij(self) -> None:
        """Staff besliste in het dashboard. De reactie geldt voor het hele bericht, dus alle screenshots tellen mee."""
        for m in await self.bot.repo.clanpot_open_reacties():
            await self.bot.repo.werk_clanpot_bij(str(m["id"]), {"reactie_open": False})
            ingame = (await self.bot.instellingen()).kanalen.get("ingame")
            if not m.get("channel_id") or not m.get("message_id") or int(m["channel_id"]) == ingame:
                continue
            kanaal = await self.bot._kanaal(int(m["channel_id"]))
            if not isinstance(kanaal, discord.TextChannel | discord.Thread):
                continue
            statussen = await self.bot.repo.clanpot_statussen(m["message_id"])
            nieuw = REACTIE[TWIJFEL] if TWIJFEL in statussen else REACTIE[GETELD] if GETELD in statussen else None
            bericht = kanaal.get_partial_message(int(m["message_id"]))
            with contextlib.suppress(discord.HTTPException):
                if self.bot.user:
                    for oud in (REACTIE[TWIJFEL], REACTIE[GETELD], "⚠️"):
                        if oud != nieuw:
                            await bericht.remove_reaction(oud, self.bot.user)
                if nieuw:
                    await bericht.add_reaction(nieuw)

    @tasks.loop(minutes=1)
    async def ronde(self) -> None:
        try:
            inst = await self.bot.instellingen()
            if not inst.aan("clanpot"):
                return
            nu = datetime.now(timezone.utc)
            if not self._coffer_ingehaald and inst.kanalen.get("ingame") is not None:
                await self._haal_coffer_in(inst, nu)
            if inst.kanalen.get("clanpot") is None:
                return
            await self.bot.repo.clanpot_ruim_hangende_op((nu - timedelta(minutes=10)).isoformat())
            if not self._ingehaald:
                await self._haal_in(inst, nu)
            await self._werk_reacties_bij()
            await self._meld(inst, nu)
        except Exception:
            log.exception("Clanpot-ronde mislukt")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Clanpot(bot))
