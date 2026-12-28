"""WOM-sync, 99/Max-felicitaties en automatische rank-ups.

Rank-ups komen niet los in Discord: per dag is er één bericht in #ranks met alle
rank-ups van die dag. De sync-samenvatting staat alleen in het dashboard-logboek.

De cog plant en post; alle rekenwerk zit in services/sync_service en de engines.
Meldingen volgen het patroon: claim (idempotent) -> post -> bevestig, en bij
een mislukte post wordt de claim vrijgegeven zodat een volgende run het
opnieuw probeert.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from functools import partial

import discord
from discord.ext import commands, tasks

from src.bot.commando import is_staff, staff
from src.bot.herstel import WACHT, Onbekend, bericht_tekst, geef_op, zoek_bericht
from src.bot.rollen import is_staffrol, rol_info
from src.bot.vvv_bot import VvvBot, embed
from src.services import sync_service
from src.services.demper import Demper
from src.services.event_engine import lokale_datum
from src.services.gemini_writer import Feiten99, FeitenMax
from src.services.instellingen import Instellingen
from src.services.osrs import metric_label
from src.services.rank_engine import (
    STAFFRANKS,
    komende_rankups_tekst,
    rank_up_dedupe_sleutel,
    rankup_dag_regels,
    rankup_dag_tekst,
    rankup_dag_titel,
)
from src.services.teksten import tekst_of_standaard, versies, vul_in
from src.services.wom_bijwerker import WomBijwerker
from src.services.wom_client import WomFout, WomPauze, wom_melding

log = logging.getLogger(__name__)

# Bewaarde gegevens van het rank-up-bericht van vandaag (bot_settings).
RANKUP_DAGBERICHT = "rankup_dagbericht"
# Lijst in bot_settings met geplaatste felicitaties die een betere tekst krijgen.
MELDING_CORRECTIES = "melding_correcties"

# Tussen de dagelijkse syncs door: elk uur de ledenlijst (ranks, wie erbij en weg is; één WOM-verzoek)
# en de levels van alle skills, zodat een nieuwe 99 snel gemeld wordt.
SNELLE_CHECK_MINUTEN = 60
SYNC_OPNIEUW = timedelta(minutes=30)  # na een mislukte volledige sync


def _staat_erin(blokjes: list[str], tekst: str) -> str | None:
    """Het blokje dat als hele regels in de tekst staat, of None."""
    return next((b for b in blokjes if f"\n{b}\n" in f"\n{tekst}\n"), None)


class Progressie(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self._sync_slot = asyncio.Lock()
        self._laatste_rankcheck: datetime | None = None
        self._laatste_99_check: datetime | None = None
        self._sync_mislukt_op: datetime | None = None
        self._crash_demper = Demper(interval=24 * 3600)
        self._bijwerker = WomBijwerker()
        self.planner.start()
        self.bijwerken.start()

    def cog_unload(self) -> None:
        self.planner.cancel()
        self.bijwerken.cancel()

    # ------------------------------------------------------------------ planner
    @tasks.loop(minutes=5)
    async def planner(self) -> None:
        try:
            inst = await self.bot.instellingen()
            nu = datetime.now(timezone.utc)
            await self._corrigeer_meldingen()
            await self._herstel_hangende(inst, nu)
            laatste = datetime.fromisoformat(inst.last_wom_sync) if inst.last_wom_sync else None
            # Tijdens een WOM-pauze (rate limit) geen nieuwe sync starten; de volgende ronde kijkt opnieuw.
            # Na een mislukte sync eerst een half uur wachten: anders komt de 99-check nooit aan de beurt.
            if ((laatste is None or nu - laatste >= timedelta(minutes=inst.sync_interval_minutes))
                    and (self._sync_mislukt_op is None or nu - self._sync_mislukt_op >= SYNC_OPNIEUW)
                    and not self.bot.wom.pauze_resterend):
                await self.volledige_sync(inst)
                if self._sync_mislukt_op is None:
                    self._laatste_99_check = nu  # de volledige sync heeft de levels net bijgewerkt
            elif ((self._laatste_99_check is None
                   or nu - self._laatste_99_check >= timedelta(minutes=SNELLE_CHECK_MINUTEN))
                  and not self.bot.wom.pauze_resterend):
                self._laatste_99_check = nu
                await self.ledencheck(inst)
                await self.uurlijkse_99_check(inst)
            if (self._laatste_rankcheck is None
                    or nu - self._laatste_rankcheck >= timedelta(minutes=inst.rank_check_interval_minutes)):
                self._laatste_rankcheck = nu
                inst = await self.bot.instellingen()
                await self.rankcheck(inst)
                await self.werk_rankup_overzicht_bij(inst)
        except Exception:
            log.exception("Planner-ronde mislukt")

    async def _corrigeer_meldingen(self) -> None:
        """Eenmalige verbeteringen van geplaatste felicitaties: de bot bewerkt zijn eigen bericht."""
        correcties = await self.bot.repo.instelling(MELDING_CORRECTIES)
        if not correcties:
            return
        for c in correcties:
            try:
                kanaal = await self.bot._kanaal(int(c["kanaal"]))
                if kanaal is None:
                    raise ValueError("kanaal niet gevonden")
                bericht = await kanaal.fetch_message(int(c["bericht"]))
                nieuw = bericht.embeds[0].copy()
                nieuw.description = str(c["tekst"])
                await bericht.edit(embed=nieuw)
            except (discord.HTTPException, ValueError, KeyError, IndexError) as fout:
                log.warning("Felicitatie corrigeren mislukt: %s", type(fout).__name__)
                await self.bot.repo.log("⚠️ Een felicitatie kon niet worden aangepast.", "waarschuwing")
        await self.bot.repo.zet_instelling(MELDING_CORRECTIES, [])

    @planner.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    # ------------------------------------------------------------------ spelers bijwerken op WOM
    @tasks.loop(minutes=1)
    async def bijwerken(self) -> None:
        if self.bot.wom.pauze_resterend:
            return
        try:
            inst = await self.bot.instellingen()
            await self._bijwerker.ronde(self.bot.wom, inst.wom_group_id, datetime.now(timezone.utc))
        except WomFout as fout:
            log.warning("Spelers bijwerken op WOM mislukt: %s", fout)
        except Exception:
            log.exception("Spelers bijwerken op WOM gecrasht")

    @bijwerken.before_loop
    async def _wacht_met_bijwerken(self) -> None:
        await self.bot.wait_until_ready()

    # ------------------------------------------------------------------ sync
    async def volledige_sync(self, inst: Instellingen) -> str:
        if self._sync_slot.locked():
            return "Er loopt al een sync."
        async with self._sync_slot:
            run = await self.bot.repo.start_run("wom_sync")
            details: dict = {}
            try:
                leden, ranks = await self._sync_leden(inst)
                # Ook bewaren als de levels hierna mislukken: de ledenwijzigingen zijn dan al verwerkt.
                details = sync_service.leden_details(leden, ranks)
                levels = await sync_service.sync_levels(self.bot.repo, self.bot.wom, inst.wom_group_id,
                                                        partial(self._claim_mijlpalen, inst))
            except WomFout as fout:
                self._sync_mislukt_op = datetime.now(timezone.utc)
                await self.bot.repo.eind_run(run, False, {**details, "fout": str(fout)})
                log.warning("WOM-sync mislukt: %s", fout)
                # Alleen in het logboek: een echte WOM-storing meldt de bewaking één keer in Discord.
                if self.bot.wom_demper.mag("wom"):
                    tekst = (wom_melding(self.bot.wom.pauze_resterend) if isinstance(fout, WomPauze)
                             else f"WOM-sync mislukt: {fout}.")
                    await self.bot.repo.log(f"⚠️ {tekst}", "waarschuwing")
                return f"Sync mislukt: {fout}"
            except Exception as fout:
                # Ook bij een onverwachte fout de run afsluiten, anders blijft hij op 'bezig' staan.
                log.exception("WOM-sync gecrasht")
                self._sync_mislukt_op = datetime.now(timezone.utc)
                await self.bot.repo.eind_run(run, False, {**details, "fout": type(fout).__name__})
                if self._crash_demper.mag("sync"):
                    await self.bot.log_staff(f"❌ WOM-sync gecrasht ({type(fout).__name__}); zie de serverlogs. De "
                                             "bot probeert het elk half uur opnieuw.", inst, niveau="fout")
                return "Sync mislukt door een interne fout. Kijk in het logboek."
            self.bot.wom_demper.reset("wom")
            self._crash_demper.reset("sync")
            self._sync_mislukt_op = None
            await self.bot.repo.zet_instelling("last_wom_sync", datetime.now(timezone.utc).isoformat())
            details |= {
                "accounts": levels.accounts_bijgewerkt, "baseline": levels.baseline_vastgelegd,
                "nieuwe_mijlpalen": len(levels.nieuwe_mijlpalen),
            }
            await self.bot.repo.eind_run(run, True, details)

            await self._verwerk_mijlpalen(levels, inst)

            # Alleen in het dashboard-logboek (en bij Leden: wie nog gekoppeld moet worden),
            # niet in #bot-logs. Fouten en waarschuwingen gaan wel naar Discord.
            samenvatting, _ = sync_service.sync_samenvatting(leden, levels, ranks)
            await self.bot.repo.log(f"🔄 {samenvatting}")
            return samenvatting

    async def _sync_leden(self, inst: Instellingen, naamgeschiedenis: bool = True
                          ) -> tuple[sync_service.LedenSyncResultaat, sync_service.WomRankResultaat]:
        """Leden en ranks uit WOM verwerken, inclusief Discord-rollen en ✅ onder rank-up-berichten."""
        repo = self.bot.repo
        tiers = await repo.rank_tiers()
        landing = self.bot.get_cog("Landing")
        leden = await sync_service.sync_leden(repo, self.bot.wom, inst.wom_group_id, {t.name for t in tiers},
                                              naamgeschiedenis,
                                              voor_vertrek=landing.noteer_vertrek if landing else None)
        ranks = sync_service.WomRankResultaat()
        if leden.weg and landing is not None:
            try:
                await landing.ruim_vertrokken_op(inst, tijdens_sync=True)
            except Exception:  # de rest van de sync gaat door
                log.exception("Rank-rollen van vertrokken leden niet aangepast")
        try:
            vandaag = lokale_datum(datetime.now(timezone.utc), inst.timezone)
            ranks = await sync_service.verwerk_wom_ranks(repo, leden, tiers, vandaag)
            if not inst.test_mode:
                per_naam = {t.name: t for t in tiers}
                for r in ranks.overgenomen:
                    if r.discord_id:
                        await self._zet_rol(int(r.discord_id), r.van, r.naar, per_naam, inst, uit_wom=True)
            taken = self.bot.get_cog("Taken")
            if ranks.afgevinkt and taken is not None:
                await taken.vink_rankups(ranks.afgevinkt)
        except Exception:
            # De leden zijn al verwerkt: wie erbij en weg is moet hoe dan ook bewaard worden.
            log.exception("Ranks uit WOM verwerken mislukt")
            ranks.mislukt += 1
        if ranks.mislukt:
            await repo.log("⚠️ Niet alle ranks uit WOM zijn verwerkt; de bot probeert het over een uur opnieuw.",
                           "waarschuwing")
        return leden, ranks

    def sync_bezig(self) -> bool:
        return self._sync_slot.locked()

    async def ledencheck(self, inst: Instellingen) -> str:
        """Tussendoor: alleen de ledenlijst van WOM (één verzoek). Schrijft alleen iets op bij nieuws."""
        if self._sync_slot.locked():
            return "Er loopt al een sync."
        async with self._sync_slot:
            try:
                leden, ranks = await self._sync_leden(inst, naamgeschiedenis=False)
                if not sync_service.is_ledennieuws(leden, ranks):
                    return "Ledencheck: niets nieuws."
                run = await self.bot.repo.start_run("leden_check")
                await self.bot.repo.eind_run(run, True, sync_service.leden_details(leden, ranks))
            except WomFout as fout:
                # Stil: de volgende ronde probeert het opnieuw, de dagelijkse sync meldt storingen.
                log.warning("Ledencheck mislukt: %s", fout)
                return f"Ledencheck mislukt: {fout}"
            except Exception as fout:
                log.exception("Ledencheck gecrasht")
                await self.bot.repo.log(f"❌ Ledencheck gecrasht ({type(fout).__name__}); zie de serverlogs.", "fout")
                return "Ledencheck mislukt door een interne fout."
            tekst, _ = sync_service.sync_samenvatting(leden, sync_service.LevelSyncResultaat(), ranks, "Ledencheck")
            await self.bot.repo.log(f"🔄 {tekst}")
            return tekst

    async def uurlijkse_99_check(self, inst: Instellingen) -> str:
        """Levels van alle skills ophalen en nieuwe 99's en max melden."""
        if self._sync_slot.locked():
            return "Er loopt al een sync."
        async with self._sync_slot:
            try:
                levels = await sync_service.sync_levels(self.bot.repo, self.bot.wom, inst.wom_group_id,
                                                        partial(self._claim_mijlpalen, inst))
            except WomFout as fout:
                # Stil: de volgende ronde probeert het opnieuw, de dagelijkse sync meldt storingen.
                log.warning("99-check mislukt: %s", fout)
                return f"99-check mislukt: {fout}"
            except Exception:
                log.exception("99-check gecrasht")
                return "99-check mislukt door een interne fout."
            await self._verwerk_mijlpalen(levels, inst)
            tekst = f"99-check: {len(levels.nieuwe_mijlpalen)} nieuwe 99/max."
            log.info(tekst)
            return tekst

    @staticmethod
    def _mijlpaal_payload(nm: sync_service.NieuweMijlpaal) -> dict:
        return {"skill": nm.mijlpaal.skill, "rsn": nm.rsn, "aantal": nm.mijlpaal.aantal_99s}

    async def _claim_mijlpalen(self, inst: Instellingen, nieuw: list[sync_service.NieuweMijlpaal]
                               ) -> list[sync_service.NieuweMijlpaal]:
        """Vastleggen vóór de levels worden opgeslagen. Valt de bot daarna stil, dan plaatst `_herstel_hangende` ze.

        Staan felicitaties uit, dan ook vastleggen (niet gepost), zodat er later geen inhaalgolf komt."""
        aan = inst.aan("felicitaties")
        return [nm for nm in nieuw
                if await self.bot.repo.claim_melding(nm.mijlpaal.soort, nm.mijlpaal.dedupe_sleutel,
                                                     member_id=nm.member_id, posted=aan,
                                                     payload=self._mijlpaal_payload(nm))]

    async def _verwerk_mijlpalen(self, levels: sync_service.LevelSyncResultaat, inst: Instellingen) -> None:
        if not levels.nieuwe_mijlpalen or not inst.aan("felicitaties"):
            return
        teksten = await self.bot.teksten()
        for nm in levels.nieuwe_mijlpalen:
            await self._post_mijlpaal(nm, inst, teksten)

    async def _post_mijlpaal(self, nm: sync_service.NieuweMijlpaal, inst: Instellingen,
                             teksten: dict[str, str]) -> None:
        m = nm.mijlpaal
        try:
            await self._plaats_mijlpaal(m.soort, m.dedupe_sleutel, self._mijlpaal_payload(nm), inst, teksten,
                                        inst.aan("ai_teksten"))
        except Exception:  # de claim blijft hangen en komt zo opnieuw; de volgende felicitatie gaat door
            log.exception("Felicitatie %s plaatsen mislukt", m.dedupe_sleutel)

    @staticmethod
    def _mijlpaal_titel(soort: str, payload: dict) -> str:
        if soort == "max":
            return f"🏆 {payload['rsn']} is MAX!"
        return f"🎉 99 {metric_label(payload.get('skill') or '')} voor {payload['rsn']}!"

    async def _plaats_mijlpaal(self, soort: str, sleutel: str, payload: dict, inst: Instellingen,
                               teksten: dict[str, str], ai: bool) -> None:
        """Lukt posten niet, dan blijft de claim staan: de level is al opgeslagen, dus een nieuwe sync ziet deze
        99 niet meer. `_herstel_hangende` plaatst hem dan alsnog."""
        rsn, aantal = payload["rsn"], int(payload.get("aantal") or 1)
        if soort == "max":
            tekst = await self.bot.gemini.schrijf_max(
                FeitenMax(rsn, aantal), sjabloon=tekst_of_standaard("felicitatie_max", teksten), ai=ai,
                prompts=teksten)
        else:
            tekst = await self.bot.gemini.schrijf_99(
                Feiten99(rsn, payload.get("skill") or "", aantal),
                sjabloon=tekst_of_standaard("felicitatie_99", teksten), ai=ai, prompts=teksten)
        bericht = await self.bot.stuur("gz", None, embed=embed(self._mijlpaal_titel(soort, payload), tekst),
                                       instellingen=inst)
        if bericht is not None:
            await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)

    # ------------------------------------------------------------------ herstel
    async def _herstel_hangende(self, inst: Instellingen, nu: datetime) -> None:
        """Rank-ups en felicitaties die geclaimd zijn maar nooit bevestigd: afronden of alsnog plaatsen."""
        claims = await self.bot.repo.hangende_claims(["rank_up", "level_99", "max"], nu, WACHT)
        if not claims or self._sync_slot.locked():  # /sync is ze misschien net aan het plaatsen
            return
        teksten = await self.bot.teksten()
        tiers = {t.name: t for t in await self.bot.repo.rank_tiers()}
        for claim in claims:
            try:
                await self._herstel(claim, inst, teksten, tiers)
            except Onbekend as reden:
                p = claim.get("payload") or {}
                await geef_op(self.bot, claim, f"Melding voor {p.get('rsn') or 'een lid'}", reden)
            except Exception:
                log.exception("Hangende melding %s herstellen mislukt", claim["dedupe_key"])

    async def _herstel(self, claim: dict, inst: Instellingen, teksten: dict[str, str], tiers: dict) -> None:
        sleutel, soort, payload = claim["dedupe_key"], claim["kind"], claim.get("payload") or {}
        sinds = datetime.fromisoformat(str(claim["created_at"]).replace("Z", "+00:00"))
        rsn = payload.get("rsn")
        if soort != "rank_up":
            if not rsn or not inst.aan("felicitaties"):
                await self.bot.repo.markeer_niet_gepost(sleutel)
                return
            if inst.kanaal_voor("gz") is None:
                return  # nog geen kanaal gekozen: over vijf minuten opnieuw kijken
            bericht = await zoek_bericht(self.bot, inst.kanaal_voor("gz"), sinds,
                                         [self._mijlpaal_titel(soort, payload)])
            if bericht is not None:
                await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)
            else:  # zonder Gemini: een herhaling mag het dagbudget niet opmaken
                await self._plaats_mijlpaal(soort, sleutel, payload, inst, teksten, ai=False)
            return
        # Het hele blokje vergelijken: op alleen de naam zou "Jan" ook bij "Jantje" passen.
        # Welke versie erin staat hangt van de plek in het bericht af, dus alle versies tellen.
        blokjes = self._rankup_versies(payload, teksten) if rsn else []
        # Het dagbericht wordt aangevuld en kan dus eerder op de dag geplaatst zijn.
        bericht = await zoek_bericht(self.bot, inst.kanaal_voor("ranks"), sinds - timedelta(days=1),
                                     ["rank-up"], gedeeld=True,
                                     past=lambda t: _staat_erin(blokjes, t) is not None) if rsn else None
        if bericht is None:
            await self.bot.repo.geef_claim_vrij(sleutel)
            self._laatste_rankcheck = None  # deze ronde nog opnieuw
            return
        lid = await self.bot.repo.lid(claim["member_id"]) if claim.get("member_id") else None
        if lid and lid.get("status") != "verlaten" and not sleutel.startswith("test:"):
            if lid.get("current_rank") == payload.get("van"):
                await self._geef_rankup(lid["id"], lid.get("discord_id"), payload.get("van"), payload["naar"], tiers,
                                        inst)
            elif lid.get("current_rank") == payload.get("naar") and lid.get("discord_id"):
                # Rank stond al goed, maar de rol kan er nog niet op zitten.
                await self._zet_rol(int(lid["discord_id"]), payload.get("van"), payload["naar"], tiers, inst)
        # Anders wist de volgende rank-up van vandaag deze regel weer uit het dagbericht.
        regel = _staat_erin(blokjes, bericht_tekst(bericht))
        opgeslagen = await self.bot.repo.instelling(RANKUP_DAGBERICHT)
        if isinstance(opgeslagen, dict) and str(opgeslagen.get("bericht")) == str(bericht.id) \
                and regel not in opgeslagen.get("regels", []):
            await self.bot.repo.zet_instelling(RANKUP_DAGBERICHT,
                                               opgeslagen | {"regels": [*opgeslagen.get("regels", []), regel]})
        await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)

    # ------------------------------------------------------------------ ranks
    async def rankcheck(self, inst: Instellingen) -> str:
        if not inst.aan("rankups"):
            return "Automatische rank-ups staan uit (zet ze aan in het dashboard)."
        vandaag = lokale_datum(datetime.now(timezone.utc), inst.timezone)
        promoties, vlaggen = await sync_service.rank_kandidaten(self.bot.repo, vandaag)
        for k in vlaggen:
            await self.bot.repo.werk_lid_bij(k.besluit.member_id, {"skip_auto_rank_until_eligible": False})
        tiers = {t.name: t for t in await self.bot.repo.rank_tiers()}
        gepost = await self._meld_promoties(promoties, tiers, inst, await self.bot.teksten(), vandaag)
        return f"Rank-check klaar: {gepost} rank-ups gemeld, {len(vlaggen)} 'te hoge rank'-vlaggen opgeheven."

    async def _meld_promoties(self, promoties: list[sync_service.RankKandidaat], tiers: dict,
                              inst: Instellingen, teksten: dict[str, str], vandaag) -> int:
        """Alle rank-ups van deze check in één bericht. Per dag is er één bericht in #ranks:
        komen er later die dag nog rank-ups bij, dan wordt dat bericht aangevuld."""
        geclaimd: list[tuple[sync_service.RankKandidaat, str]] = []
        regels: list[str] = []
        # Versies komen om de beurt, zodat niet twee leden onder elkaar dezelfde grap krijgen.
        eerder, _ = rankup_dag_regels(await self.bot.repo.instelling(RANKUP_DAGBERICHT), vandaag,
                                      inst.kanaal_voor("ranks"), [])
        for k in promoties:
            b = k.besluit
            sleutel = rank_up_dedupe_sleutel(b.member_id, b.naar_rank or "")
            if inst.test_mode:
                # In testmodus niets definitiefs: aparte sleutel en de rank blijft staan,
                # zodat de echte melding alsnog komt zodra de testmodus uit gaat.
                sleutel = f"test:{sleutel}"
            if not await self.bot.repo.claim_melding("rank_up", sleutel, member_id=b.member_id,
                                                     payload={"van": b.van_rank, "naar": b.naar_rank,
                                                              "dagen": b.dagen_in_clan, "rsn": k.rsn}):
                continue
            blokjes = self._rankup_versies({
                "rsn": k.rsn, "dagen": b.dagen_in_clan, "van": b.van_rank, "naar": b.naar_rank}, teksten)
            regels.append(blokjes[(vandaag.toordinal() + len(eerder) + len(regels)) % len(blokjes)])
            geclaimd.append((k, sleutel))
        if not geclaimd:
            return 0

        bericht = await self._plaats_rankup_dagbericht(regels, vandaag, inst)
        if bericht is None:
            for _, sleutel in geclaimd:
                await self.bot.repo.geef_claim_vrij(sleutel)
            return 0
        for k, sleutel in geclaimd:
            b = k.besluit
            try:
                if not inst.test_mode:
                    await self._geef_rankup(b.member_id, k.member.get("discord_id"), b.van_rank, b.naar_rank or "",
                                            tiers, inst)
                # Als laatste: gaat er iets mis, dan rondt `_herstel_hangende` dit lid af.
                await self.bot.repo.bevestig_melding(sleutel, bericht.channel.id, bericht.id)
            except Exception:  # één lid mag de rest niet ophouden
                log.exception("Rank-up %s afronden mislukt", sleutel)
        return len(geclaimd)

    @staticmethod
    def _rankup_versies(p: dict, teksten: dict[str, str]) -> list[str]:
        """Het blokje voor dit lid, in elke versie van de tekst."""
        waarden = {"rsn": p.get("rsn") or "onbekend", "dagen": p.get("dagen"), "van": p.get("van"),
                   "naar": p.get("naar")}
        keuzes = versies(tekst_of_standaard("rankup", teksten)) or versies(tekst_of_standaard("rankup", {}))
        return [vul_in(v, waarden).strip() for v in keuzes]

    async def _geef_rankup(self, member_id: str, discord_id: str | None, van: str | None, naar: str, tiers: dict,
                           inst: Instellingen) -> None:
        if ((await self.bot.repo.lid(member_id)) or {}).get("status") == "verlaten":
            return  # net uit de clan: geen nieuwe rank en geen rol
        await self.bot.repo.werk_lid_bij(member_id, {"current_rank": naar, "skip_auto_rank_until_eligible": False})
        await self.bot.repo.log_rank_wijziging(member_id, van, naar, "auto")
        if discord_id:
            await self._zet_rol(int(discord_id), van, naar, tiers, inst)

    async def _plaats_rankup_dagbericht(self, nieuw: list[str], vandaag, inst: Instellingen
                                        ) -> discord.Message | None:
        kanaal_id = inst.kanaal_voor("ranks")
        opgeslagen = await self.bot.repo.instelling(RANKUP_DAGBERICHT)
        regels, bestaand = rankup_dag_regels(opgeslagen, vandaag, kanaal_id, nieuw)
        bericht: discord.Message | None = None
        if bestaand:
            kanaal = await self.bot._kanaal(kanaal_id)
            if isinstance(kanaal, discord.TextChannel | discord.Thread):
                try:
                    # Mentions in een bewerkt bericht pingen niet opnieuw; alleen nieuwe namen tellen.
                    bericht = await kanaal.get_partial_message(int(bestaand)).edit(
                        embed=self._rankup_embed(regels, vandaag))
                except (discord.NotFound, discord.Forbidden):
                    bericht = None  # weggehaald of geen rechten: dan een nieuw bericht
                except discord.HTTPException as fout:
                    log.warning("Rank-upbericht niet bewerkt: %s", fout)
                    return None  # Discord hapert: geen tweede bericht, de volgende rankcheck probeert het opnieuw
        if bericht is None:
            regels = list(nieuw)
            bericht = await self.bot.stuur("ranks", None, embed=self._rankup_embed(regels, vandaag),
                                           instellingen=inst)
        if bericht is not None:
            await self.bot.repo.zet_instelling(RANKUP_DAGBERICHT, {
                "datum": vandaag.isoformat(), "kanaal": str(bericht.channel.id), "bericht": str(bericht.id),
                "regels": regels,
            })
        return bericht

    @staticmethod
    def _rankup_embed(regels: list[str], vandaag) -> discord.Embed:
        e = embed(rankup_dag_titel(vandaag, len(regels)), rankup_dag_tekst(regels))
        e.set_footer(text="Staff: ken de ranks ook in-game toe. Zodra Wise Old Man de nieuwe ranks ziet, "
                          "zet de bot hier zelf ✅.")
        return e

    @commands.Cog.listener()
    async def on_raw_reaction_add(self, payload: discord.RawReactionActionEvent) -> None:
        """✅ van staff onder het rank-up-bericht = in-game toegekend (zichtbaar in het dashboard)."""
        if str(payload.emoji) != "✅" or payload.user_id == getattr(self.bot.user, "id", None):
            return
        lid = payload.member
        if lid is None or not is_staff(lid, await self.bot.instellingen()):
            return
        # Eén dagbericht bevat meerdere rank-ups: ✅ vinkt ze allemaal af.
        for melding in await self.bot.repo.meldingen_op_bericht(str(payload.message_id)):
            if melding.get("kind") == "rank_up" and not melding.get("afgevinkt_op"):
                await self.bot.repo.vink_melding_af(melding["id"], f"discord:{lid.display_name}")

    async def werk_rankup_overzicht_bij(self, inst: Instellingen) -> None:
        """Eén vast bericht in het rank-kanaal met de rank-ups van de komende 14 dagen; wordt bijgewerkt."""
        if not inst.aan("rankups"):
            return
        vandaag = lokale_datum(datetime.now(timezone.utc), inst.timezone)
        regels = await sync_service.komende_rankups_lijst(self.bot.repo, vandaag, binnen_dagen=14)
        e = embed("📅 Rank-ups de komende 2 weken", komende_rankups_tekst(regels))
        e.set_footer(text="Zelf kijken: /mijnrank · zoeken: /rankups dagen:90 rank:Warden")
        opgeslagen = await self.bot.repo.instelling("rank_overzicht_bericht") or {}
        kanaal_id = inst.kanaal_voor("ranks")
        if kanaal_id and str(opgeslagen.get("kanaal")) == str(kanaal_id) and opgeslagen.get("bericht"):
            kanaal = self.bot.get_channel(int(kanaal_id))
            try:
                if isinstance(kanaal, discord.abc.Messageable):
                    await kanaal.get_partial_message(int(opgeslagen["bericht"])).edit(embed=e)
                    return
            except (discord.NotFound, discord.Forbidden):
                pass  # weggehaald of geen rechten: dan een nieuw bericht
            except discord.HTTPException as fout:
                log.warning("Rank-overzicht niet bewerkt: %s", fout)
                return
        nieuw = await self.bot.stuur("ranks", None, embed=e, instellingen=inst)
        if nieuw:
            await self.bot.repo.zet_instelling("rank_overzicht_bericht",
                                               {"kanaal": str(nieuw.channel.id), "bericht": str(nieuw.id)})

    async def zet_rol_voor_lid(self, member_id: str, van: str | None, inst: Instellingen) -> str:
        """Discord-rol gelijkzetten met de rank in de database (na een wijziging in het dashboard)."""
        lid = await self.bot.repo.lid(member_id)
        if lid is None:
            raise RuntimeError("lid niet gevonden")
        if not lid.get("discord_id"):
            return "Geen Discord gekoppeld; alleen de rank in de database is aangepast."
        if lid.get("status") == "verlaten":
            return "Dit lid is uit de clan; de Discord-rol is niet aangepast."
        tiers = {t.name: t for t in await self.bot.repo.rank_tiers()}
        naar = lid.get("current_rank")
        if not getattr(tiers.get(naar or ""), "discord_role_id", None):
            return f"Aan {naar} is geen Discord-rol gekoppeld (Instellingen › rank-ladder)."
        if inst.test_mode:
            return "Testmodus: de Discord-rol is niet aangepast en volgt later ook niet vanzelf."
        if naar in STAFFRANKS:
            await self._zet_rol(int(lid["discord_id"]), van, naar, tiers, inst)  # haalt alleen een hógere rol weg
            return f"{naar} is een staffrank. Die rol geeft de bot niet; geef hem zelf in Discord."
        await self._zet_rol(int(lid["discord_id"]), van, naar, tiers, inst)
        return f"Discord-rol bijgewerkt naar {naar}."

    async def _zet_rol(self, discord_id: int, van: str | None, naar: str | None, tiers: dict,
                       inst: Instellingen, uit_wom: bool = False) -> None:
        """`uit_wom`: niemand van staff koos deze rank hier. Dan deelt de bot geen staffrol uit, want een lid kan
        een RSN van een ander hebben opgegeven."""
        guild = self.bot.guild()
        nieuw = tiers.get(naar or "")
        if guild is None or nieuw is None or not nieuw.discord_role_id:
            return
        bekend = guild.get_member(discord_id)
        wie = bekend.display_name if bekend else f"Discord-lid {discord_id}"  # geen tag, ook niet in #bot-logs
        try:
            lid = bekend or await guild.fetch_member(discord_id)
            rol = guild.get_role(int(nieuw.discord_role_id))
            if rol is None:
                await self._waarschuw(f"Rol voor {naar} bestaat niet meer (ID {nieuw.discord_role_id}).", inst)
                return
            if rol >= guild.me.top_role:
                await self._waarschuw(
                    f"Kan rol {rol.name} niet geven aan {lid.display_name}: mijn rol staat te laag in de lijst.", inst)
                return
            oud = tiers.get(van or "")
            oude_rol = guild.get_role(int(oud.discord_role_id)) if oud and oud.discord_role_id else None
            # Ook als een staffrank-rol per ongeluk aan een lagere rank gekoppeld is, deelt de bot hem niet uit.
            staf = naar in STAFFRANKS or any(t.discord_role_id == nieuw.discord_role_id
                                             for n, t in tiers.items() if n in STAFFRANKS)
            # Een rol die iets mag beheren deelt de bot nooit uit, wie de rank ook koos.
            beheerrol = bool(rol_info(guild, rol, inst).rechten)
            zelf_doen = rol not in lid.roles and (staf or beheerrol or uit_wom and is_staffrol(guild, rol, inst))
            if zelf_doen:
                await self._waarschuw(f"{lid.display_name} heeft nu rank {naar}. Die rol geef ik niet; geef hem "
                                      "zelf in Discord als het klopt.", inst)
            else:  # eerst erbij, dan pas eraf: zo staat niemand zonder rank-rol
                await lid.add_roles(rol, reason=f"Nieuwe rank: {naar}")
            # Kreeg iemand de nieuwe staffrol nog niet, dan gaat alleen een hógere oude rol eraf (verlaging in-game).
            if (oude_rol and oude_rol != rol and oude_rol in lid.roles and oude_rol < guild.me.top_role
                    and (not zelf_doen or rol < oude_rol)):
                await lid.remove_roles(oude_rol, reason=f"Nieuwe rank: {naar}")
        except discord.NotFound:
            await self._waarschuw(f"Discord-lid {discord_id} niet gevonden voor rank-up naar {naar}.", inst)
        except discord.Forbidden:
            await self._waarschuw(f"Geen rechten om rollen aan te passen voor {wie} ({naar}).", inst)
        except discord.HTTPException as fout:
            await self._waarschuw(f"Rol toekennen mislukt voor {wie}: {fout}", inst)

    async def _waarschuw(self, tekst: str, inst: Instellingen) -> None:
        await self.bot.log_staff(f"⚠️ {tekst}", inst, niveau="waarschuwing")

    # ------------------------------------------------------------------ commands
    @commands.hybrid_command(name="sync", description="(Staff) Nu leden en levels ophalen bij WOM")
    @staff
    async def sync(self, ctx: commands.Context) -> None:
        await ctx.defer(ephemeral=True)
        tekst = await self.volledige_sync(await self.bot.instellingen())
        await ctx.send(tekst[:1900], ephemeral=True)

    @commands.hybrid_command(name="rankcheck", description="(Staff) Ranks nu controleren")
    @staff
    async def rankcheck_cmd(self, ctx: commands.Context) -> None:
        await ctx.defer(ephemeral=True)
        tekst = await self.rankcheck(await self.bot.instellingen())
        await ctx.send(tekst, ephemeral=True)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Progressie(bot))
