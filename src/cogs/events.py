"""BOTW/SOTW-events: plannen, Discord-agenda, herinneringen, tussenstanden en uitslag."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone

import discord
from discord import app_commands
from discord.ext import commands, tasks

from src.bot.commando import keuze_waarde, staff
from src.bot.vvv_bot import VvvBot, embed
from src.db.repository import event_uit_rij
from src.services.discord_events import bouw_spec
from src.services.event_engine import (
    Deelnemer,
    EventFout,
    EventInfo,
    TriggerSoort,
    bepaal_triggers,
    bereken_stand,
    lokale_tijd_tekst,
    nieuwe_status,
    parse_lokale_tijd,
    valideer_event,
)
from src.services.gemini_writer import FeitenAankondiging, FeitenStand, stand_tekst
from src.services.instellingen import Instellingen
from src.services.leaderboard import podium
from src.services.osrs import BOSSES, SKILLS, metric_label, wiki_url
from src.services.wom_client import WomFout, WomPauze, wom_melding

log = logging.getLogger(__name__)


SOORT_KEUZES = [
    app_commands.Choice(name="Boss of the Week (BOTW)", value="BOTW"),
    app_commands.Choice(name="Skill of the Week (SOTW)", value="SOTW"),
]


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


class Events(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot
        self.ronde.start()

    def cog_unload(self) -> None:
        self.ronde.cancel()

    # ------------------------------------------------------------------ commands
    @commands.hybrid_group(name="event", description="BOTW en SOTW")
    async def groep(self, ctx: commands.Context) -> None:
        # Alleen bij prefix-gebruik zonder subcommando (`!event`).
        if ctx.invoked_subcommand is None:
            await self.lijst(ctx)

    @groep.command(name="nieuw", description="(Staff) Event plannen")
    @app_commands.describe(
        doel="Boss (BOTW) of skill (SOTW)",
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
        return [app_commands.Choice(name=metric_label(m), value=m) for m in treffers][:25]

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
        inst = await self.bot.instellingen()
        rijen = await self.bot.repo.lopende_events()
        if not rijen:
            await ctx.send("Er staan geen events gepland.", ephemeral=True)
            return
        e = embed("Events")
        for r in rijen[:10]:
            ev = event_uit_rij(r)
            e.add_field(name=f"[{ev.type}] {ev.title} — {metric_label(ev.metric)}", inline=False,
                        value=f"{lokale_tijd_tekst(ev.starts_at, inst.timezone)} t/m "
                              f"{lokale_tijd_tekst(ev.ends_at, inst.timezone)} ({ev.status})")
        await ctx.send(embed=e, ephemeral=True)

    @groep.command(name="stand", description="Live stand")
    async def stand(self, ctx: commands.Context, *, event: str) -> None:
        await ctx.defer(ephemeral=True)
        rij = await self._zoek_event(event)
        if rij is None:
            await ctx.send("Event niet gevonden. Kies er een uit de lijst of gebruik (een deel van) de titel.",
                           ephemeral=True)
            return
        ev = event_uit_rij(rij)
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
        return [app_commands.Choice(name=f"[{r['type']}] {r['title']}"[:100], value=r["id"])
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
    async def _aankondiging(self, ev: EventInfo, inst: Instellingen, wens: str | None = None,
                            ai: bool | None = None) -> discord.Embed:
        """Aankondiging als embed; de tekst schrijft Gemini (als AI-teksten aan staan)."""
        tekst = await self.bot.gemini.schrijf_aankondiging(
            FeitenAankondiging(ev.type, ev.title, ev.metric, wens),
            ai=inst.aan("ai_teksten") if ai is None else ai, prompts=await self.bot.teksten(),
        )
        e = embed(f"📣 [{ev.type}] {ev.title}",
                  f"{tekst}\n\n📖 [{metric_label(ev.metric)} op de OSRS Wiki]({wiki_url(ev.metric)})")
        e.add_field(name="Start", value=lokale_tijd_tekst(ev.starts_at, inst.timezone))
        e.add_field(name="Einde", value=lokale_tijd_tekst(ev.ends_at, inst.timezone))
        e.set_footer(text="Update je account op Wise Old Man vóór de start, anders telt je voortgang niet mee.")
        return e

    async def plaats_bericht(self, ev: EventInfo, wens: str | None, inst: Instellingen) -> discord.Message | None:
        """Extra eventbericht op verzoek van staff (Discord of dashboard), altijd met AI als dat kan."""
        e = await self._aankondiging(ev, inst, wens=wens, ai=True)
        return await self.bot.stuur("events", None, embed=e, instellingen=inst)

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
        bericht = await self.bot.stuur("events", None, embed=await self._aankondiging(ev, inst),
                                       instellingen=inst)
        if bericht:
            await self.bot.repo.werk_event_bij(ev.id, {"announce_message_id": str(bericht.id)})
            await self.bot.log_staff(f"📣 Event aangekondigd: [{ev.type}] {ev.title}", inst)
        return bericht

    async def _annuleer(self, rij: dict, inst: Instellingen) -> None:
        """Annuleer een event: status, Discord-agenda-item weg en (als het al
        aangekondigd was) een bericht in #events."""
        await self.bot.repo.werk_event_bij(rij["id"], {"status": "geannuleerd"})
        guild = self.bot.guild()
        if guild and rij.get("discord_event_id"):
            try:
                se = await guild.fetch_scheduled_event(int(rij["discord_event_id"]))
                await se.delete()
            except discord.HTTPException as fout:
                await self.bot.log_staff(f"⚠️ Discord-agenda-item niet verwijderd: {fout}", inst,
                                         niveau="waarschuwing")
        if rij.get("announce_message_id"):
            await self.bot.stuur("events", f"❌ **{rij['title']}** gaat helaas niet door.", instellingen=inst)
        await self.bot.log_staff(f"❌ Event geannuleerd: [{rij['type']}] {rij['title']}", inst)

    async def _feiten(self, ev: EventInfo, inst: Instellingen, eindstand: bool) -> FeitenStand:
        nu = datetime.now(timezone.utc)
        eind = min(nu, ev.ends_at)
        gains = await self.bot.wom.groep_gains(inst.wom_group_id, ev.metric, ev.starts_at, eind)
        stand = bereken_stand([Deelnemer(g.display_name, g.gained) for g in gains])
        return FeitenStand(ev.type, ev.title, ev.metric, stand, eindstand,
                           None if eindstand else _tijd_over(ev.ends_at, nu))

    # ------------------------------------------------------------------ geplande ronde
    @tasks.loop(minutes=1)
    async def ronde(self) -> None:
        try:
            inst = await self.bot.instellingen()
            # Annuleren is opruimen en gebeurt altijd, ook als eventmeldingen uit staan.
            for rij in await self.bot.repo.te_annuleren_events():
                await self._annuleer(rij, inst)
            if not inst.aan("events"):
                return
            nu = datetime.now(timezone.utc)
            for rij in await self.bot.repo.lopende_events():
                await self._verwerk(event_uit_rij(rij), inst, nu)
        except Exception:
            log.exception("Event-ronde mislukt")

    @ronde.before_loop
    async def _wacht(self) -> None:
        await self.bot.wait_until_ready()

    async def _verwerk(self, ev: EventInfo, inst: Instellingen, nu: datetime) -> None:
        status = nieuwe_status(ev, nu)
        al = await self.bot.repo.gelogde_sleutels(f"event:{ev.id}:")
        triggers = bepaal_triggers(ev, nu, al, inst.reminder_minutes, inst.dagelijkse_tijd, inst.timezone)
        for t in triggers:
            if not await self.bot.repo.claim_melding(f"event_{t.soort.value}", t.dedupe_sleutel, event_id=ev.id):
                continue
            try:
                bericht = await self._post_trigger(ev, t.soort, inst, nu)
            except WomFout as fout:
                await self.bot.repo.geef_claim_vrij(t.dedupe_sleutel)
                # Volgende ronde probeert het opnieuw (na de WOM-pauze); staff krijgt hooguit één
                # WOM-melding per uur, gedeeld met de sync.
                log.warning("WOM-fout bij %s (%s): %s", ev.title, t.soort.value, fout)
                if self.bot.wom_demper.mag("wom"):
                    tekst = (wom_melding(self.bot.wom.pauze_resterend) if isinstance(fout, WomPauze)
                             else f"Uitslag van {ev.title} lukt nu niet: {fout}.")
                    await self.bot.log_staff(f"⚠️ {tekst}", inst, niveau="waarschuwing")
                return
            if bericht is None:
                await self.bot.repo.geef_claim_vrij(t.dedupe_sleutel)
                return
            await self.bot.repo.bevestig_melding(t.dedupe_sleutel, bericht.channel.id, bericht.id)
        # Pas op 'afgelopen' zetten als de uitslag echt gepost is.
        uitslag_gepost = any(t.soort == TriggerSoort.EINDE for t in triggers) or f"event:{ev.id}:einde" in al
        if status != ev.status and (status != "afgelopen" or uitslag_gepost):
            await self.bot.repo.werk_event_bij(ev.id, {"status": status})

    async def _post_trigger(self, ev: EventInfo, soort: TriggerSoort, inst: Instellingen,
                            nu: datetime) -> discord.Message | None:
        doel = metric_label(ev.metric)
        if soort == TriggerSoort.AANKONDIGING:
            return await self._kondig_aan(ev, inst)
        teksten = await self.bot.teksten()
        ai = inst.aan("ai_teksten")

        async def kort(soort_ai: str, waarden: dict, fallback: str, emoji: str,
                       wiki: bool = False) -> discord.Message | None:
            tekst = await self.bot.gemini.schrijf(soort_ai, {"titel": ev.title, "doel": doel, **waarden},
                                                  fallback, ai=ai, prompts=teksten, max_tokens=150)
            tekst = tekst if tekst == fallback else f"{emoji} {tekst}"
            if wiki:  # een uur van tevoren: link naar de wiki voor tips en gear
                tekst += f"\n📖 Tips en gear: [{doel} op de OSRS Wiki](<{wiki_url(ev.metric)}>)"
            return await self.bot.stuur("events", tekst, instellingen=inst)

        if soort == TriggerSoort.HERINNERING_START:
            return await kort("herinnering_start", {"minuten": inst.reminder_minutes}, (
                f"⏰ Over {inst.reminder_minutes} minuten begint **{ev.title}** ({doel})! "
                "Update je account nog even op Wise Old Man, dan telt alles mee."), "⏰",
                wiki=True)
        if soort == TriggerSoort.START:
            return await kort("start", {}, f"🚀 **{ev.title}** is begonnen! Succes allemaal met {doel}.", "🚀")
        if soort == TriggerSoort.HERINNERING_EINDE:
            feiten = await self._feiten(ev, inst, eindstand=False)
            leider = feiten.stand.winnaars[0].rsn if feiten.stand.winnaars else "nog niemand"
            return await kort("herinnering_einde", {"minuten": inst.reminder_minutes, "leider": leider}, (
                f"🏁 Laatste {inst.reminder_minutes} minuten van **{ev.title}**! {leider} staat nu bovenaan. "
                "Tijd voor de eindsprint!"), "🏁")
        if soort in (TriggerSoort.DAGELIJKSE_UPDATE, TriggerSoort.EINDE):
            eind = soort == TriggerSoort.EINDE
            feiten = await self._feiten(ev, inst, eindstand=eind)
            tekst = await self.bot.gemini.schrijf_stand(feiten, ai=ai, prompts=teksten)
            titel = f"🏆 Uitslag {ev.title}" if eind else f"📊 Tussenstand {ev.title}"
            e = embed(titel, tekst)
            e.add_field(name="Stand", value=stand_tekst(feiten)[:1024], inline=False)
            if eind:
                await self.bot.repo.werk_event_bij(ev.id, {"final_standings": [
                    {"positie": r.positie, "rsn": r.rsn, "gained": r.gained} for r in feiten.stand.regels[:50]
                ]})
                await self.bot.repo.sla_winnaars_op(ev.id, podium(feiten.stand.regels))
            return await self.bot.stuur("events", None, embed=e, instellingen=inst)
        return None


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Events(bot))
