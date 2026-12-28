"""BOTW, SOTW en losse events: plannen, Discord-agenda, herinneringen, live stand en uitslag.

Zo min mogelijk berichten in Discord. Per event plaatst de bot alleen:
1. de aankondiging (bij aanmaken), 2. een herinnering voor de start,
3. één live stand die steeds wordt bewerkt, 4. een herinnering voor het einde en
5. de uitslag met prijzen. Een los event zonder boss of skill heeft geen stand: daar blijft het
bij 1 en 2. Annuleren bewerkt de aankondiging in plaats van een nieuw bericht.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import re
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import discord
from discord import app_commands
from discord.ext import commands, tasks

from src.bot.commando import keuze_waarde, staff
from src.bot.herstel import WACHT, Onbekend, geef_op, zoek_bericht
from src.bot.knoppen import GeenInhoud, MeedoenKnop, meedoen_view
from src.bot.vvv_bot import VvvBot, embed
from src.db.repository import event_uit_rij, tijd_van
from src.services.discord_events import bouw_spec
from src.services.event_engine import (
    MEEDOEN_KOP,
    Deelnemer,
    EventFout,
    EventInfo,
    Stand,
    TriggerSoort,
    bepaal_triggers,
    bereken_stand,
    deelnemers_veld,
    doel_tekst,
    eenheid,
    formatteer_getal,
    in_velden,
    live_kop,
    live_top,
    lokale_tijd_tekst,
    met_soort,
    nieuwe_status,
    parse_lokale_tijd,
    prijzen_tekst,
    prijzenlijst,
    stand_verversen,
    valideer_event,
    volgende_week,
    wie_wint_bij_doel,
)
from src.services.gemini_writer import FeitenAankondiging, FeitenStand, fallback_aankondiging, stand_tekst
from src.services.instellingen import Instellingen
from src.services.leaderboard import podium
from src.services.osrs import BOSSES, SKILLS, metric_label, wiki_url
from src.services.wom_client import WomFout, WomPauze, wom_melding

log = logging.getLogger(__name__)
MAX_AANKONDIGING = 1900  # grens van de kolom events.aankondiging

# Eén WOM-verzoek per event: de top 50 is ruim genoeg voor de live top 10 en de uitslag.
WOM_TOP = 50
GEEN_EVENTS = "Er staan geen events gepland."


SOORT_KEUZES = [
    app_commands.Choice(name="Boss of the Week (BOTW)", value="BOTW"),
    app_commands.Choice(name="Skill of the Week (SOTW)", value="SOTW"),
    app_commands.Choice(name="Eigen event", value="LOS"),
]
GEEN_DOEL = "geen"  # los event zonder boss of skill


def is_uuid(tekst: str) -> bool:
    """Autocomplete geeft een event-ID, maar een lid kan ook zelf iets typen."""
    try:
        uuid.UUID(tekst)
        return True
    except ValueError:
        return False


def _tijd_over(einde: datetime, nu: datetime) -> str:
    rest = einde - nu
    if rest.days >= 1:
        return f"nog {rest.days} dag{'en' if rest.days > 1 else ''}"
    uren = max(1, int(rest.total_seconds() // 3600))
    return f"nog {uren} uur"


def namen(regels) -> str:
    """"A", "A en B" of "A, B en C"."""
    lijst = [x.rsn for x in regels]
    return lijst[0] if len(lijst) == 1 else f"{', '.join(lijst[:-1])} en {lijst[-1]}" if lijst else ""


def _prijzen_velden(e: discord.Embed, tekst: str) -> None:
    """Prijzen in de embed; bij veel winnaars verdeeld over twee velden."""
    for i, deel in enumerate(in_velden(tekst)):
        e.add_field(name="🎁 Prijzen" if i == 0 else "\u200b", value=deel, inline=False)


class Events(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        # Laatst opgehaalde stand per event, zodat een herinnering of /event stand vlak na
        # een live-update geen tweede WOM-verzoek kost.
        self._standen: dict[str, tuple[datetime, Stand]] = {}
        self._meedoen_sloten: dict[str, asyncio.Lock] = {}
        self.ronde.start()

    async def cog_load(self) -> None:
        self.bot.add_dynamic_items(MeedoenKnop)

    def cog_unload(self) -> None:
        self.ronde.cancel()

    # ------------------------------------------------------------------ commands
    @commands.hybrid_group(name="event", description="BOTW, SOTW, losse events en drop-events")
    async def groep(self, ctx: commands.Context) -> None:
        # Alleen bij prefix-gebruik zonder subcommando (`!event`).
        if ctx.invoked_subcommand is None:
            await self.lijst(ctx)

    @groep.command(name="nieuw", description="(Staff) Event plannen")
    @app_commands.describe(
        doel="Boss of skill; bij een los event mag ook 'geen'",
        start="Starttijd, bv. 2026-12-20 20:00 (Nederlandse tijd)",
        eind="Eindtijd, bv. 2026-12-27 20:00 (Nederlandse tijd)",
    )
    @app_commands.choices(soort=SOORT_KEUZES)
    @staff
    async def nieuw(self, ctx: commands.Context, soort: str, titel: str,
                    doel: str, start: str, eind: str) -> None:
        await ctx.defer(ephemeral=True)
        inst = await self.bot.instellingen()
        nu = datetime.now(timezone.utc)
        try:
            starts_at = parse_lokale_tijd(start, inst.timezone)
            ends_at = parse_lokale_tijd(eind, inst.timezone)
            soort = keuze_waarde(soort, SOORT_KEUZES) or soort.upper()
            doel = doel.strip().lower().replace(" ", "_")
            if soort == "LOS" and doel == GEEN_DOEL:
                doel = ""
            valideer_event(soort, doel, starts_at, ends_at, nu)
        except EventFout as fout:
            await ctx.send(str(fout), ephemeral=True)
            return

        rij = await self.bot.repo.maak_event({
            "type": soort, "title": titel[:90], "metric": doel,
            "starts_at": starts_at.isoformat(), "ends_at": ends_at.isoformat(),
            "status": "actief" if starts_at <= nu else "gepland",
            "created_by": str(ctx.author.id), "bron": "discord",
        })
        # Aankondiging en Discord-agenda-item lopen via dezelfde route als
        # events uit het dashboard; dit verwerkt ze meteen i.p.v. na een minuut.
        await self._verwerk(event_uit_rij(rij), inst, nu)
        await ctx.send(f"Event **{titel}** staat gepland.", ephemeral=True)

    @nieuw.autocomplete("doel")
    async def _doel_autocomplete(self, interaction: discord.Interaction, huidig: str):
        soort = getattr(interaction.namespace, "soort", None)
        bron = SKILLS if soort == "SOTW" else BOSSES if soort == "BOTW" else SKILLS + BOSSES
        # Discord toont max. 25 opties: typ een deel van de naam om verder te zoeken.
        h = huidig.lower().strip()
        treffers = [m for m in bron if h.replace(" ", "_") in m or h in metric_label(m).lower()]
        keuzes = [app_commands.Choice(name=metric_label(m), value=m) for m in treffers]
        if soort == "LOS" and h in GEEN_DOEL:
            keuzes.insert(0, app_commands.Choice(name="Geen boss of skill", value=GEEN_DOEL))
        return keuzes[:25]

    @groep.command(name="annuleer", description="(Staff) Event annuleren")
    @staff
    async def annuleer(self, ctx: commands.Context, *, event: str) -> None:
        await ctx.defer(ephemeral=True)
        rij = await self._zoek_event(event)
        if rij is None or rij["status"] not in ("gepland", "actief"):
            await ctx.send("Dat event bestaat niet of is al voorbij.", ephemeral=True)
            return
        await self._annuleer(rij, await self.bot.instellingen())
        await ctx.send("Event geannuleerd.", ephemeral=True)

    @groep.command(name="bericht", description="(Staff) Eventbericht met AI")
    @app_commands.describe(event="Welk event (leeg = eerstvolgende)", wens="Bv. 'grappig, noem de pet'")
    @staff
    async def bericht(self, ctx: commands.Context, event: str | None = None, *, wens: str | None = None) -> None:
        """`!event bericht` (eerstvolgende), `!event bericht zulrah maak het spannend`."""
        await ctx.defer(ephemeral=True)
        rij = await self._zoek_event(event) if event else None
        if rij is None or rij["status"] not in ("gepland", "actief"):
            # Geen (lopend) event herkend: dan hoort het eerste woord bij de wens.
            if event:
                wens = f"{event} {wens or ''}".strip()
            lopend = await self.bot.repo.lopende_events()
            rij = min(lopend, key=lambda r: r["starts_at"]) if lopend else None
        if rij is None:
            await ctx.send("Er is geen gepland of lopend event.", ephemeral=True)
            return
        if rij.get("type") == "DROP":
            await ctx.send("Een drop-event heeft zijn eigen berichten; dit commando is voor de andere events.",
                           ephemeral=True)
            return
        inst = await self.bot.instellingen()
        geplaatst = await self.plaats_bericht(event_uit_rij(rij), wens, inst)
        if geplaatst is None:
            await ctx.send("Niet geplaatst: er is geen kanaal ingesteld (in testmodus: #test).", ephemeral=True)
            return
        await ctx.send(f"Bericht voor **{rij['title']}** geplaatst in {geplaatst.channel.mention}.", ephemeral=True)

    @bericht.autocomplete("event")
    async def _bericht_autocomplete(self, interaction: discord.Interaction, huidig: str):
        return await self._event_autocomplete(interaction, huidig)

    @groep.command(name="lijst", description="Geplande en lopende events")
    async def lijst(self, ctx: commands.Context) -> None:
        e = await self.lijst_embed()
        await ctx.send(**({"embed": e} if e else {"content": GEEN_EVENTS}), ephemeral=True)

    async def lijst_inhoud(self, _gebruiker: discord.abc.User | None = None) -> dict:
        """Voor het snelmenu /vvv."""
        e = await self.lijst_embed()
        if e is None:
            raise GeenInhoud(GEEN_EVENTS)
        return {"embed": e}

    async def lijst_embed(self) -> discord.Embed | None:
        """Alle geplande en lopende events, ook drop-events (die hebben geen skill of boss)."""
        inst = await self.bot.instellingen()
        rijen = await self.bot.repo.alle_open_events()
        if not rijen:
            return None
        e = embed("Events")
        for r in rijen[:10]:
            ev = event_uit_rij(r)
            doel = "drop-event, screenshots inleveren" if ev.type == "DROP" else metric_label(ev.metric)
            naam = met_soort(ev.type, ev.title) + (f" — {doel}" if doel else "")
            e.add_field(name=naam[:256], inline=False,
                        value=f"{lokale_tijd_tekst(ev.starts_at, inst.timezone)} t/m "
                              f"{lokale_tijd_tekst(ev.ends_at, inst.timezone)} ({ev.status})")
        return e

    @groep.command(name="stand", description="Live stand")
    async def stand(self, ctx: commands.Context, *, event: str) -> None:
        await ctx.defer(ephemeral=True)
        rij = await self._zoek_event(event)
        if rij is None:
            await ctx.send("Event niet gevonden. Kies er een uit de lijst of gebruik (een deel van) de titel.",
                           ephemeral=True)
            return
        if rij.get("type") == "DROP":
            await ctx.send("Voor een drop-event staat de live stand in het inleverkanaal.", ephemeral=True)
            return
        ev = event_uit_rij(rij)
        if not ev.metric:
            await ctx.send(f"**{ev.title}** heeft geen boss of skill, dus er is geen stand.", ephemeral=True)
            return
        if ev.starts_at > datetime.now(timezone.utc):
            await ctx.send(f"**{ev.title}** is nog niet begonnen.", ephemeral=True)
            return
        inst = await self.bot.instellingen()
        try:
            feiten = await self._feiten(ev, inst, eindstand=False)
        except WomFout as fout:
            await ctx.send(f"Wise Old Man is even niet bereikbaar: {fout}", ephemeral=True)
            return
        await ctx.send(embed=embed(f"Stand {ev.title}", stand_tekst(feiten)), ephemeral=True)

    @annuleer.autocomplete("event")
    @stand.autocomplete("event")
    async def _event_autocomplete(self, interaction: discord.Interaction, huidig: str):
        rijen = await self.bot.repo.lopende_events()
        return [app_commands.Choice(name=met_soort(r['type'], r['title'])[:100], value=r["id"])
                for r in rijen if huidig.lower() in r["title"].lower()][:25]

    async def _zoek_event(self, invoer: str) -> dict | None:
        """Slash levert de ID (autocomplete); met de prefix typ je (een deel van) de titel."""
        if is_uuid(invoer):
            return await self.bot.repo.event(invoer)
        zoek = invoer.strip().lower()
        rijen = await self.bot.repo.lopende_events()
        exact = [r for r in rijen if r["title"].lower() == zoek]
        deels = [r for r in rijen if zoek in r["title"].lower()]
        kandidaten = exact or deels
        return kandidaten[0] if len(kandidaten) == 1 else None

    # ------------------------------------------------------------------ hulpfuncties
    async def _aankondigingstekst(self, ev: EventInfo, inst: Instellingen, wens: str | None = None,
                                  ai: bool | None = None) -> str:
        """De lopende tekst van een aankondiging; Gemini schrijft hem (als AI-teksten aan staan)."""
        return await self.bot.gemini.schrijf_aankondiging(
            FeitenAankondiging(ev.type, ev.title, ev.metric, wens),
            ai=inst.aan("ai_teksten") if ai is None else ai, prompts=await self.bot.teksten(),
        )

    def _aankondiging_embed(self, ev: EventInfo, inst: Instellingen, tekst: str,
                            eigen: bool = False) -> discord.Embed:
        """Aankondiging als embed: de tekst, tijden en prijzen. `eigen` = tekst van staff: daar komt
        geen zin van de bot bij; anders horen de wiki-link en de WOM-tip erbij."""
        if ev.metric and not eigen:
            tekst += f"\n\n📖 [{metric_label(ev.metric)} op de OSRS Wiki]({wiki_url(ev.metric)})"
        e = embed(f"📣 {met_soort(ev.type, ev.title)}", tekst)
        e.add_field(name="Start", value=lokale_tijd_tekst(ev.starts_at, inst.timezone))
        e.add_field(name="Einde", value=lokale_tijd_tekst(ev.ends_at, inst.timezone))
        if ev.locatie:
            e.add_field(name="📍 Waar", value=ev.locatie, inline=False)
        if ev.doel:
            e.add_field(name="🎯 Doel", value=f"{formatteer_getal(ev.doel)} {eenheid(ev.type, ev.metric)}"
                        f" ({wie_wint_bij_doel(ev.doel_winnaars)})", inline=False)
        if ev.prijzen:
            _prijzen_velden(e, prijzen_tekst(ev.type, list(ev.prijzen)))
        if ev.metric and not eigen:
            e.set_footer(text="Update je account op Wise Old Man vóór de start, anders telt je voortgang niet mee.")
        return e

    # ------------------------------------------------------------------ meedoen
    def _slot(self, event_id: str) -> asyncio.Lock:
        """Eén tegelijk aan de aankondiging: klikken, aanpassen en annuleren overschrijven elkaar anders."""
        return self._meedoen_sloten.setdefault(event_id, asyncio.Lock())

    async def _deelnemers_veld(self, event_id: str) -> tuple[str, str]:
        namen_ = [discord.utils.escape_markdown(discord.utils.escape_mentions(n))
                  for n in await self.bot.repo.deelnemers(event_id)]
        return deelnemers_veld(namen_)

    async def wissel_deelname(self, interaction: discord.Interaction, event_id: str) -> str:
        """Klik op "Ik doe mee": aan- of afmelden en de telling in de aankondiging bijwerken.

        Eén klik tegelijk per event, zodat het bericht altijd de laatste lijst toont.
        """
        async with self._slot(event_id):
            rij = await self.bot.repo.event(event_id)
            if not rij or not rij.get("meedoen") or rij["status"] in ("annuleren", "geannuleerd"):
                return "Aanmelden kan niet meer voor dit event."
            ev = event_uit_rij(rij)
            if nieuwe_status(ev, datetime.now(timezone.utc)) == "afgelopen":
                return "Dit event is al voorbij."
            doet_mee = await self.bot.repo.wissel_deelname(
                event_id, str(interaction.user.id), interaction.user.display_name)
            try:
                # Opnieuw ophalen: tijdens het wachten kan de aankondiging aangepast zijn.
                bericht = await interaction.message.fetch() if interaction.message else None
            except discord.HTTPException as fout:
                log.warning("Aankondiging van %s niet opgehaald: %s", ev.title, fout)
                bericht = None
            if bericht and bericht.embeds:
                kop, tekst = await self._deelnemers_veld(event_id)
                e = bericht.embeds[0]
                plek = next((i for i, v in enumerate(e.fields) if (v.name or "").startswith(MEEDOEN_KOP)), None)
                if plek is None:
                    e.add_field(name=kop, value=tekst, inline=False)
                else:
                    e.set_field_at(plek, name=kop, value=tekst, inline=False)
                try:
                    await interaction.edit_original_response(embed=e)
                except discord.HTTPException as fout:
                    # De aanmelding staat; de volgende klik zet de telling weer goed.
                    log.warning("Telling van %s niet bijgewerkt: %s", ev.title, fout)
        return ("Top, je doet mee! Kun je toch niet? Klik dan nog een keer op de knop."
                if doet_mee else "Je bent afgemeld. Bedenk je je, klik dan opnieuw.")

    async def _aankondiging(self, ev: EventInfo, inst: Instellingen, wens: str | None = None,
                            ai: bool | None = None) -> discord.Embed:
        """Aankondiging als embed: de tekst uit het dashboard, anders schrijft Gemini hem (als AI aan staat)."""
        if ev.aankondiging and not wens:
            return self._aankondiging_embed(ev, inst, ev.aankondiging, eigen=True)
        return self._aankondiging_embed(ev, inst, await self._aankondigingstekst(ev, inst, wens, ai))

    async def schrijf_concept(self, ev: EventInfo, wens: str | None, inst: Instellingen) -> tuple[str, bool]:
        """Tekst voor een extra eventbericht, als concept voor het dashboard (nog niet plaatsen).

        Geeft ook terug of Gemini hem schreef (False = de vaste tekst, bv. budget op of geen key).
        """
        tekst = await self._aankondigingstekst(ev, inst, wens=wens, ai=True)
        return tekst, tekst != fallback_aankondiging(FeitenAankondiging(ev.type, ev.title, ev.metric, wens))

    async def plaats_bericht(self, ev: EventInfo, wens: str | None, inst: Instellingen,
                             tekst: str | None = None) -> discord.Message | None:
        """Extra eventbericht in #events. Met `tekst` (concept dat staff heeft nagekeken) gaat
        precies die tekst mee; zonder schrijft Gemini hem nu (bv. vanuit Discord)."""
        eigen = tekst is not None
        if tekst is None:
            tekst = await self._aankondigingstekst(ev, inst, wens=wens, ai=True)
        return await self.bot.stuur("events", None, embed=self._aankondiging_embed(ev, inst, tekst, eigen=eigen),
                                    instellingen=inst)

    async def _maak_discord_event(self, ev: EventInfo, inst: Instellingen) -> int | None:
        guild = self.bot.guild()
        if guild is None:
            return None
        spec = bouw_spec(ev, inst.timezone)
        start = max(spec.start, datetime.now(timezone.utc) + timedelta(minutes=2))
        try:
            se = await guild.create_scheduled_event(
                name=spec.naam, description=spec.omschrijving, start_time=start, end_time=spec.eind,
                entity_type=discord.EntityType.external, privacy_level=discord.PrivacyLevel.guild_only,
                location=spec.locatie,
            )
            return se.id
        except discord.HTTPException as fout:
            await self.bot.log_staff(f"⚠️ Discord-agenda-item aanmaken mislukt: {fout}", inst,
                                     niveau="waarschuwing")
            return None

    async def _kondig_aan(self, ev: EventInfo, inst: Instellingen) -> discord.Message | None:
        """Discord-agenda-item (één keer) + aankondiging in #events."""
        rij = await self.bot.repo.event(ev.id) or {}
        if not rij.get("discord_event_id"):
            # Meteen opslaan: mislukt de aankondiging hierna, dan komt er bij de
            # volgende poging geen tweede agenda-item bij.
            discord_event_id = await self._maak_discord_event(ev, inst)
            if discord_event_id:
                await self.bot.repo.werk_event_bij(ev.id, {"discord_event_id": str(discord_event_id)})
        aankondiging = await self._aankondiging(ev, inst)
        extra: dict = {"ping_rol": ev.ping_rol_id} if ev.ping_rol_id else {}
        if ev.meedoen:
            kop, tekst = await self._deelnemers_veld(ev.id)
            aankondiging.add_field(name=kop, value=tekst, inline=False)
            extra["view"] = meedoen_view(ev.id)
        bericht = await self.bot.stuur("events", None, embed=aankondiging, instellingen=inst, **extra)
        if bericht:
            await self.bot.repo.werk_event_bij(ev.id, {"announce_message_id": str(bericht.id)})
            await self._bewaar_aankondiging(ev, aankondiging.description)
            await self.bot.repo.log(f"📣 Event aangekondigd: {met_soort(ev.type, ev.title)}")
        return bericht

    async def _bewaar_aankondiging(self, ev: EventInfo, tekst: str | None) -> None:
        """Bewaar wat er in Discord staat, zodat staff het in het dashboard ziet en kan aanpassen.

        Los van het bericht-ID en zonder afkappen: past het niet in de kolom, dan blijft die leeg.
        """
        if ev.aankondiging or not tekst or len(tekst) > MAX_AANKONDIGING:
            return
        try:
            await self.bot.repo.bewaar_aankondiging(ev.id, tekst)
        except Exception as fout:  # het bericht staat er al; dit mag de eventronde niet stoppen
            log.warning("Aankondiging van %s niet bewaard: %s", ev.title, type(fout).__name__)

    async def _annuleer(self, rij: dict, inst: Instellingen) -> None:
        """Annuleer een event: status, Discord-agenda-item weg en de aankondiging (en een
        eventuele live stand) bewerken naar 'gaat niet door'. Geen nieuw bericht."""
        await self.bot.repo.werk_event_bij(rij["id"], {"status": "geannuleerd"})
        guild = self.bot.guild()
        if guild and rij.get("discord_event_id"):
            try:
                se = await guild.fetch_scheduled_event(int(rij["discord_event_id"]))
                await se.delete()
            except discord.HTTPException as fout:
                await self.bot.log_staff(f"⚠️ Discord-agenda-item niet verwijderd: {fout}", inst,
                                         niveau="waarschuwing")
        weg = embed(f"❌ {rij['title']} gaat niet door", "Dit event is geannuleerd.")
        for kanaal_sleutel, bericht_sleutel in ((None, "announce_message_id"),
                                                ("stand_kanaal_id", "stand_bericht_id")):
            if rij.get(bericht_sleutel):
                await self._bewerk(rij.get(kanaal_sleutel) if kanaal_sleutel else inst.kanaal_voor("events"),
                                   rij[bericht_sleutel], weg, losmaken=True)
        await self.bot.repo.log(f"❌ Event geannuleerd: {met_soort(rij['type'], rij['title'])}")

    async def werk_discord_bij(self, rij: dict, inst: Instellingen) -> str:
        async with self._slot(str(rij["id"])):
            return await self._werk_discord_bij(rij, inst)

    async def _werk_discord_bij(self, rij: dict, inst: Instellingen) -> str:
        """Na een wijziging in het dashboard (titel, tijden, prijzen): het agenda-item en de aankondiging
        bijwerken. Geen nieuw bericht en geen nieuwe AI-tekst; de live stand volgt bij de volgende update."""
        ev = event_uit_rij(rij)
        gedaan: list[str] = []
        guild = self.bot.guild()
        if guild and rij.get("discord_event_id"):
            spec = bouw_spec(ev, inst.timezone)
            try:
                se = await guild.fetch_scheduled_event(int(rij["discord_event_id"]))
                velden: dict = {"name": spec.naam, "description": spec.omschrijving, "end_time": spec.eind,
                                "location": spec.locatie}
                if se.status == discord.EventStatus.scheduled:
                    # Een begonnen agenda-item laat Discord niet meer verzetten; alleen het einde.
                    velden["start_time"] = max(spec.start, datetime.now(timezone.utc) + timedelta(minutes=2))
                await se.edit(**velden)
                gedaan.append("agenda-item")
            except (discord.HTTPException, ValueError) as fout:
                await self.bot.log_staff(f"⚠️ Discord-agenda-item van {ev.title} niet bijgewerkt: {fout}", inst,
                                         niveau="waarschuwing")
        kanaal_id = inst.kanaal_voor("events")
        if rij.get("announce_message_id") and kanaal_id:
            kanaal = await self.bot._kanaal(int(kanaal_id))
            if isinstance(kanaal, discord.TextChannel | discord.Thread):
                try:
                    bericht = await kanaal.fetch_message(int(rij["announce_message_id"]))
                    e = bericht.embeds[0] if bericht.embeds else embed("")
                    e.title = f"📣 {met_soort(ev.type, ev.title)}"
                    # Alleen als de tekst echt anders is: een ongewijzigde tekst houdt de voettekst van de bot.
                    if ev.aankondiging and ev.aankondiging != e.description:
                        e.description = ev.aankondiging
                        e.remove_footer()
                    e.clear_fields()
                    e.add_field(name="Start", value=lokale_tijd_tekst(ev.starts_at, inst.timezone))
                    e.add_field(name="Einde", value=lokale_tijd_tekst(ev.ends_at, inst.timezone))
                    if ev.locatie:
                        e.add_field(name="📍 Waar", value=ev.locatie, inline=False)
                    if ev.doel:
                        e.add_field(name="🎯 Doel", value=f"{formatteer_getal(ev.doel)} {eenheid(ev.type, ev.metric)}"
                                    f" ({wie_wint_bij_doel(ev.doel_winnaars)})", inline=False)
                    if ev.prijzen:
                        _prijzen_velden(e, prijzen_tekst(ev.type, list(ev.prijzen)))
                    if ev.meedoen:
                        kop, tekst = await self._deelnemers_veld(ev.id)
                        e.add_field(name=kop, value=tekst, inline=False)
                    await bericht.edit(embed=e, view=meedoen_view(ev.id) if ev.meedoen else None)
                    gedaan.append("aankondiging")
                except discord.HTTPException as fout:
                    log.warning("Aankondiging van %s niet bijgewerkt: %s", ev.title, fout)
        if not gedaan:
            return "Niets bij te werken in Discord (nog niet aangekondigd)."
        return f"{ev.title}: {' en '.join(gedaan)} bijgewerkt."

    async def _bewerk(self, kanaal_id: int | str | None, bericht_id: str, e: discord.Embed,
                      losmaken: bool = False) -> bool:
        """Bewerk een eerder bericht van de bot. False als dat niet lukt (weg of geen rechten)."""
        if not kanaal_id:
            return False
        kanaal = await self.bot._kanaal(int(kanaal_id))
        if not isinstance(kanaal, discord.TextChannel | discord.Thread):
            return False
        try:
            bericht = await kanaal.get_partial_message(int(bericht_id)).edit(
                content=None, embed=e, **({"view": None} if losmaken else {}))
        except discord.HTTPException:
            return False
        if losmaken:
            with contextlib.suppress(discord.HTTPException):
                await bericht.unpin()
        return True

    async def _feiten(self, ev: EventInfo, inst: Instellingen, eindstand: bool) -> FeitenStand:
        """Stand van een event. Werkt meteen het live-bericht en het dashboard bij.

        Een stand die jonger is dan 5 minuten wordt hergebruikt (geen tweede WOM-verzoek);
        de eindstand wordt altijd vers opgehaald."""
        nu = datetime.now(timezone.utc)
        bewaard = self._standen.get(ev.id)
        if not eindstand and bewaard and nu - bewaard[0] < timedelta(minutes=5):
            stand = bewaard[1]
        else:
            gains = await self.bot.wom.groep_gains(inst.wom_group_id, ev.metric, ev.starts_at,
                                                   min(nu, ev.ends_at), max_aantal=WOM_TOP)
            stand = bereken_stand([Deelnemer(g.display_name, g.gained) for g in gains])
            self._standen[ev.id] = (nu, stand)
            await self._toon_live(ev, stand, inst, nu, eindstand)
        return FeitenStand(ev.type, ev.title, ev.metric, stand, eindstand,
                           None if eindstand else _tijd_over(ev.ends_at, nu), ev.doel, ev.doel_winnaars)

    # ------------------------------------------------------------------ live top 10
    def _live_embed(self, ev: EventInfo, stand: Stand, inst: Instellingen, nu: datetime,
                    eind: bool) -> discord.Embed:
        top = live_top([Deelnemer(r.rsn, r.gained) for r in stand.regels])
        feiten = FeitenStand(ev.type, ev.title, ev.metric, Stand(regels=top), eind)
        e = embed(live_kop(ev.type, ev.title, len(top), eind), stand_tekst(feiten))
        if ev.doel:
            e.add_field(name="🎯 Doel", value=doel_tekst(ev.type, ev.metric, ev.doel, stand.regels)[:1024],
                        inline=False)
        if ev.prijzen:
            _prijzen_velden(e, prijzen_tekst(ev.type, list(ev.prijzen)))
        tijd = nu.astimezone(ZoneInfo(inst.timezone))
        if eind:
            e.set_footer(text=f"Afgelopen · {metric_label(ev.metric)}")
        else:
            e.set_footer(text=f"{metric_label(ev.metric)} · bijgewerkt {tijd:%H:%M} · {_tijd_over(ev.ends_at, nu)}"
                              " · telt je voortgang niet? Update op Wise Old Man")
        return e

    async def _toon_live(self, ev: EventInfo, stand: Stand, inst: Instellingen, nu: datetime,
                         eind: bool) -> None:
        """Eén Discord-bericht per event dat steeds wordt bijgewerkt, plus een kopie voor het dashboard."""
        top = live_top([Deelnemer(r.rsn, r.gained) for r in stand.regels])
        velden: dict = {"live_stand": {"regels": [{"positie": r.positie, "rsn": r.rsn, "gained": r.gained}
                                                  for r in top],
                                       "deelnemers": len(stand.regels), "eind": eind},
                        "stand_bijgewerkt_op": nu.isoformat()}
        rij = await self.bot.repo.event(ev.id) or {}
        e = self._live_embed(ev, stand, inst, nu, eind)
        kanaal_id = inst.kanaal_voor("events")
        bericht: discord.Message | None = None
        if rij.get("stand_bericht_id") and rij.get("stand_kanaal_id") == str(kanaal_id):
            kanaal = await self.bot._kanaal(kanaal_id)
            if isinstance(kanaal, discord.TextChannel | discord.Thread):
                try:
                    bericht = await kanaal.get_partial_message(int(rij["stand_bericht_id"])).edit(embed=e)
                except (discord.NotFound, discord.Forbidden):
                    bericht = None  # weggehaald: dan een nieuw bericht
                except discord.HTTPException as fout:
                    # Discord hapert even. Het bericht staat er nog: geen tweede plaatsen.
                    log.warning("Live stand %s niet bewerkt: %s", ev.title, fout)
                    await self.bot.repo.werk_event_bij(ev.id, {"live_stand": velden["live_stand"]})
                    return
        if bericht is None and not eind:
            bericht = await self.bot.stuur("events", None, embed=e, instellingen=inst)
            if bericht is not None:
                velden.update(stand_kanaal_id=str(bericht.channel.id), stand_bericht_id=str(bericht.id))
                with contextlib.suppress(discord.HTTPException):  # geen pinrecht: werkt ook zonder
                    await bericht.pin(reason=f"Live stand {ev.title}")
        elif bericht is not None and eind:
            with contextlib.suppress(discord.HTTPException):
                await bericht.unpin(reason=f"{ev.title} is afgelopen")
        await self.bot.repo.werk_event_bij(ev.id, velden)

    async def _ververs_live(self, rij: dict, inst: Instellingen, nu: datetime) -> None:
        """Elk `stand_interval_minuten` per lopend event: één WOM-verzoek, alleen deze metric."""
        ev = event_uit_rij(rij)
        if not ev.metric or not (ev.starts_at <= nu < ev.ends_at):
            return
        laatst = rij.get("stand_bijgewerkt_op")
        laatst_dt = datetime.fromisoformat(str(laatst).replace("Z", "+00:00")) if laatst else None
        if not stand_verversen(laatst_dt, nu, inst.stand_interval_minuten):
            return
        try:
            await self._feiten(ev, inst, eindstand=False)
        except WomFout as fout:
            log.warning("Live stand %s niet bijgewerkt: %s", ev.title, fout)

    # ------------------------------------------------------------------ geplande ronde
    @tasks.loop(minutes=1)
    async def ronde(self) -> None:
        try:
            inst = await self.bot.instellingen()
            # Annuleren is opruimen en gebeurt altijd, ook als eventmeldingen uit staan.
            for rij in await self.bot.repo.te_annuleren_events():
                async with self._slot(rij["id"]):
                    await self._annuleer(rij, inst)
            if not inst.aan("events"):
                return
            nu = datetime.now(timezone.utc)
            rijen = await self.bot.repo.lopende_events()
            await self._herstel_hangende(rijen, inst, nu)
            for rij in rijen:
                try:
                    await self._verwerk(event_uit_rij(rij), inst, nu)
                    await self._ververs_live(rij, inst, nu)
                except Exception:  # één kapot event mag de andere niet ophouden
                    log.exception("Event %s verwerken mislukt", rij.get("title"))
            await self._herhaal(inst, nu)
            self._standen = {k: v for k, v in self._standen.items() if nu - v[0] < timedelta(hours=1)}
        except Exception:
            log.exception("Event-ronde mislukt")

    async def _herhaal(self, inst: Instellingen, nu: datetime) -> None:
        """Wekelijks event voorbij: het volgende klaarzetten. De gewone ronde kondigt het daarna één keer aan."""
        for rij in await self.bot.repo.te_herhalen_events():
            start, eind = volgende_week(tijd_van(rij["starts_at"]), tijd_van(rij["ends_at"]), nu, inst.timezone)
            if await self.bot.repo.herhaal_event(rij, start, eind):
                await self.bot.repo.log(f"Wekelijks event klaargezet: {rij['title']}, "
                                        f"{lokale_tijd_tekst(start, inst.timezone)}")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    async def _herstel_hangende(self, rijen: list[dict], inst: Instellingen, nu: datetime) -> None:
        """Geclaimd maar niet bevestigd: staat het bericht er, dan afronden; anders komt het deze ronde opnieuw."""
        per_id = {str(r["id"]): r for r in rijen}
        soorten = [f"event_{s.value}" for s in TriggerSoort]
        for claim in await self.bot.repo.hangende_claims(soorten, nu, WACHT, dagen=30):
            rij = per_id.get(str(claim.get("event_id")))
            if rij is None:
                continue
            ev = event_uit_rij(rij)
            soort = claim["dedupe_key"].rsplit(":", 1)[-1]
            # Een eigen tekst van staff noemt de titel niet altijd; dan zoeken op het begin van die tekst.
            eigen = ev.teksten.get(soort, "") if soort != TriggerSoort.EINDE.value else ""
            # Het langste vaste stuk tussen de invulplekken.
            zoek = max(re.split(r"\{[^}]*\}", eigen), key=len).strip()[:40] if eigen else ev.title
            if soort == TriggerSoort.EINDE.value:
                zoek = f"Uitslag {ev.title}"
            elif not eigen and soort.startswith("herinnering"):
                # Gemini noemt de titel niet altijd; het teken vooraan staat er wel altijd.
                zoek = "⏰" if soort == TriggerSoort.HERINNERING_START.value else "🏁"
            try:
                if len(zoek) < 4:
                    raise Onbekend("de eigen tekst is te kort om terug te vinden")
                bericht = await zoek_bericht(
                    self.bot, inst.kanaal_voor("events"), tijd_van(claim["created_at"]), [zoek],
                    [str(rij.get("stand_bericht_id"))])
            except Onbekend as reden:
                await geef_op(self.bot, claim, f"Melding ({soort}) van {ev.title}", reden)
                continue
            except discord.HTTPException as fout:
                log.warning("Hangende melding %s niet nagekeken: %s", claim["dedupe_key"], fout)
                continue
            if bericht is None:
                await self.bot.repo.geef_claim_vrij(claim["dedupe_key"])
                continue
            if soort == TriggerSoort.AANKONDIGING.value and not rij.get("announce_message_id"):
                await self.bot.repo.werk_event_bij(ev.id, {"announce_message_id": str(bericht.id)})
            await self.bot.repo.bevestig_melding(claim["dedupe_key"], bericht.channel.id, bericht.id)

    async def _verwerk(self, ev: EventInfo, inst: Instellingen, nu: datetime) -> None:
        status = nieuwe_status(ev, nu)
        al = await self.bot.repo.gelogde_sleutels(f"event:{ev.id}:")
        triggers = bepaal_triggers(ev, nu, al, inst.reminder_minutes)
        for t in triggers:
            if not await self.bot.repo.claim_melding(f"event_{t.soort.value}", t.dedupe_sleutel, event_id=ev.id):
                continue
            try:
                bericht = await self._post_trigger(ev, t.soort, inst, nu)
            except WomFout as fout:
                await self.bot.repo.geef_claim_vrij(t.dedupe_sleutel)
                # Volgende ronde probeert het opnieuw (na de WOM-pauze). Hooguit één logregel per uur,
                # gedeeld met de sync; een echte WOM-storing meldt de bewaking één keer in Discord.
                log.warning("WOM-fout bij %s (%s): %s", ev.title, t.soort.value, fout)
                if self.bot.wom_demper.mag("wom"):
                    tekst = (wom_melding(self.bot.wom.pauze_resterend) if isinstance(fout, WomPauze)
                             else f"Uitslag van {ev.title} lukt nu niet: {fout}.")
                    await self.bot.repo.log(f"⚠️ {tekst}", "waarschuwing")
                return
            if bericht is None:
                await self.bot.repo.geef_claim_vrij(t.dedupe_sleutel)
                return
            await self.bot.repo.bevestig_melding(t.dedupe_sleutel, bericht.channel.id, bericht.id)
            for k in t.dekt:  # herinnering die in de aankondiging is opgegaan: niet meer apart sturen
                await self.bot.repo.claim_melding(f"event_{k.rsplit(':', 1)[-1]}", k, event_id=ev.id, posted=False)
        # Pas op 'afgelopen' zetten als de uitslag echt gepost is.
        uitslag_gepost = (not ev.metric or any(t.soort == TriggerSoort.EINDE for t in triggers)
                          or (f"event:{ev.id}:einde" in al
                              and await self.bot.repo.is_bevestigd(f"event:{ev.id}:einde")))
        if status != ev.status and (status != "afgelopen" or uitslag_gepost):
            await self.bot.repo.werk_event_bij(ev.id, {"status": status})

    async def _post_trigger(self, ev: EventInfo, soort: TriggerSoort, inst: Instellingen,
                            nu: datetime) -> discord.Message | None:
        doel = metric_label(ev.metric)
        if soort == TriggerSoort.AANKONDIGING:
            return await self._kondig_aan(ev, inst)
        # Tekst die staff zelf schreef gaat er precies zo uit; er komt geen zin van de bot bij.
        eigen = ev.teksten.get(soort.value, "") if soort != TriggerSoort.EINDE else ""
        if eigen:
            if "{leider}" in eigen:
                feiten = await self._feiten(ev, inst, eindstand=False)
                winnaars = feiten.stand.winnaars
                eigen = eigen.replace("{leider}", namen([w for w in winnaars if w.positie == 1]) or "nog niemand")
            return await self.bot.stuur("events", eigen, instellingen=inst)
        if soort == TriggerSoort.HERINNERING_START and not ev.metric:
            return await self.bot.stuur(
                "events", f"⏰ Over {inst.reminder_minutes} minuten begint **{ev.title}**!", instellingen=inst)
        teksten = await self.bot.teksten()
        ai = inst.aan("ai_teksten")

        async def kort(soort_ai: str, waarden: dict, fallback: str, emoji: str,
                       wiki: bool = False) -> discord.Message | None:
            tekst = await self.bot.gemini.schrijf(soort_ai, {"titel": ev.title, "doel": doel, **waarden},
                                                  fallback, ai=ai, prompts=teksten, max_tokens=150,
                                                  event_type=ev.type)
            tekst = tekst if tekst == fallback else f"{emoji} {tekst}"
            if wiki:  # een uur van tevoren: link naar de wiki voor tips en gear
                tekst += f"\n📖 Tips en gear: [{doel} op de OSRS Wiki](<{wiki_url(ev.metric)}>)"
            return await self.bot.stuur("events", tekst, instellingen=inst)

        if soort == TriggerSoort.HERINNERING_START:
            return await kort("herinnering_start", {"minuten": inst.reminder_minutes}, (
                f"⏰ Over {inst.reminder_minutes} minuten begint **{ev.title}** ({doel})! "
                "Update je account nog even op Wise Old Man, dan telt alles mee."), "⏰",
                wiki=True)
        if soort == TriggerSoort.HERINNERING_EINDE:
            feiten = await self._feiten(ev, inst, eindstand=False)
            leider = feiten.stand.winnaars[0].rsn if feiten.stand.winnaars else "nog niemand"
            return await kort("herinnering_einde", {"minuten": inst.reminder_minutes, "leider": leider}, (
                f"🏁 Laatste {inst.reminder_minutes} minuten van **{ev.title}**! {leider} staat nu bovenaan. "
                "Tijd voor de eindsprint!"), "🏁")
        if soort == TriggerSoort.EINDE:
            # Eén bericht met eindstand en prijzen. De live stand wordt tegelijk bijgewerkt
            # naar de eindstand (bewerken, geen nieuw bericht).
            feiten = await self._feiten(ev, inst, eindstand=True)
            tekst = ev.teksten.get("uitslag", "")
            if "{winnaar}" in tekst:
                # Bij een doel wint wie het haalde; anders de eerste plek (ook bij gelijke stand samen).
                if ev.doel:
                    wie = [x for x in feiten.stand.regels if x.gained >= ev.doel][:ev.doel_winnaars or None]
                else:
                    wie = [x for x in feiten.stand.winnaars if x.positie == 1]
                # Niemand gewonnen: dan schrijft de bot zelf, in plaats van iemand te feliciteren.
                tekst = tekst.replace("{winnaar}", namen(wie)) if wie else ""
            if not tekst:
                tekst = await self.bot.gemini.schrijf_stand(feiten, ai=ai, prompts=teksten)
            e = embed(f"🏆 Uitslag {ev.title}", tekst)
            e.add_field(name="Eindstand", value=stand_tekst(feiten)[:1024], inline=False)
            gewonnen = prijzenlijst(feiten.stand.regels, list(ev.prijzen), ev.doel, ev.doel_winnaars)
            if ev.doel:
                e.add_field(name="🎯 Doel", value=doel_tekst(ev.type, ev.metric, ev.doel, feiten.stand.regels)[:1024],
                            inline=False)
            if ev.prijzen:
                _prijzen_velden(e, prijzen_tekst(ev.type, [], gewonnen, ev.metric))
            await self.bot.repo.werk_event_bij(ev.id, {"final_standings": [
                {"positie": r.positie, "rsn": r.rsn, "gained": r.gained} for r in feiten.stand.regels[:50]
            ]})
            prijswinnaars = {w.rsn for w in gewonnen}
            op_podium = podium(feiten.stand.regels)
            await self.bot.repo.sla_winnaars_op(
                ev.id, [r for r in feiten.stand.regels if r in op_podium or r.rsn in prijswinnaars],
                {w.rsn: w.prijs for w in gewonnen})
            return await self.bot.stuur("events", None, embed=e, instellingen=inst)
        return None


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Events(bot))
