"""Beheer: status, testmodus, config en help. Dun: alleen invoer en weergave.

Alle commando's zijn hybride: `/status` en `!status` (met de ingestelde prefix) doen hetzelfde.
"""

from __future__ import annotations

from datetime import datetime, timezone

import discord
from discord import app_commands
from discord.ext import commands

from src.bot.commando import keuze_waarde, staff
from src.bot.vvv_bot import VvvBot, embed
from src.services.event_engine import EventFout, lokale_tijd_tekst, parse_uur_minuut
from src.services.instellingen import FEATURES, controleer_bijnaam, controleer_prefix

KANAAL_KEUZES = [
    app_commands.Choice(name="#gz (99's en max)", value="gz"),
    app_commands.Choice(name="#events", value="events"),
    app_commands.Choice(name="#ranks", value="ranks"),
    app_commands.Choice(name="#welkom (als DM's dicht staan)", value="welkom"),
    app_commands.Choice(name="#bot-logs", value="bot_logs"),
    app_commands.Choice(name="#test (testmodus)", value="test"),
]


def _duur(sec: float) -> str:
    sec = int(sec)
    d, sec = divmod(sec, 86400)
    u, sec = divmod(sec, 3600)
    m, _ = divmod(sec, 60)
    return f"{d}d {u}u {m}m" if d else f"{u}u {m}m"


class Admin(commands.Cog):
    def __init__(self, bot: VvvBot) -> None:
        self.bot = bot

    # ------------------------------------------------------------------ /status
    @commands.hybrid_command(name="status", description="Toon de status van de bot")
    async def status(self, ctx: commands.Context) -> None:
        await ctx.defer(ephemeral=True)
        inst = await self.bot.instellingen()
        events = await self.bot.repo.lopende_events()
        nu = datetime.now(timezone.utc)

        e = embed("Status Vrienden van Varrock-bot")
        e.add_field(name="Uptime", value=_duur((nu - self.bot.gestart_op).total_seconds()))
        e.add_field(name="Latency", value=f"{self.bot.latency * 1000:.0f} ms")
        e.add_field(name="Testmodus", value="🧪 aan" if inst.test_mode else "✅ uit")
        e.add_field(name="Laatste WOM-sync",
                    value=lokale_tijd_tekst(datetime.fromisoformat(inst.last_wom_sync), inst.timezone)
                    if inst.last_wom_sync else "nog niet")
        e.add_field(name="Gemini", value="actief" if self.bot.gemini.actief else "uit (standaardteksten)")
        e.add_field(name="WOM-groep", value=str(inst.wom_group_id))
        e.add_field(name="Prefix", value=f"`{inst.prefix}`")
        e.add_field(name="Bijnaam", value=inst.bijnaam or "—")
        if events:
            regels = [f"**[{ev['type']}] {ev['title']}** ({ev['status']}) — eindigt "
                      f"{lokale_tijd_tekst(datetime.fromisoformat(ev['ends_at']), inst.timezone)}"
                      for ev in events[:10]]
            e.add_field(name="Events", value="\n".join(regels), inline=False)
        else:
            e.add_field(name="Events", value="Geen actieve of geplande events", inline=False)
        e.add_field(
            name="Taken",
            value=(f"WOM-sync elke {inst.sync_interval_minutes} min · rank-check elke "
                   f"{inst.rank_check_interval_minutes} min · dagelijkse eventupdate om {inst.daily_update_time}"),
            inline=False,
        )
        e.add_field(name="Functies", inline=False, value=" · ".join(
            f"{'✅' if inst.aan(k) else '⛔'} {k}" for k in FEATURES))
        kanalen = ", ".join(f"{k}: {f'<#{v}>' if v else '—'}" for k, v in inst.kanalen.items())
        e.add_field(name="Kanalen", value=kanalen, inline=False)
        await ctx.send(embed=e, ephemeral=True)

    # ------------------------------------------------------------------ /testmodus
    @commands.hybrid_command(name="testmodus", description="Zet de testmodus aan of uit")
    @app_commands.describe(aan="Aan: meldingen naar het testkanaal en geen rolwijzigingen")
    @staff
    async def testmodus(self, ctx: commands.Context, aan: bool) -> None:
        await self.bot.repo.zet_instelling("test_mode", aan)
        tekst = ("🧪 Testmodus staat **aan**: meldingen gaan naar het testkanaal en ik pas geen rollen aan."
                 if aan else
                 "✅ Testmodus staat **uit**: meldingen gaan naar de echte kanalen en rollen worden toegekend.")
        await ctx.send(tekst, ephemeral=True)
        await self.bot.log_staff(f"{ctx.author.mention} zette de testmodus {'aan' if aan else 'uit'}.")

    # ------------------------------------------------------------------ /config
    @commands.hybrid_group(name="config", description="Instellingen van de bot aanpassen")
    @staff
    async def config(self, ctx: commands.Context) -> None:
        # Alleen bij prefix-gebruik zonder subcommando (`!config`).
        if ctx.invoked_subcommand is None:
            await ctx.send(f"Gebruik: `{ctx.clean_prefix}config kanaal|rol|dagelijkse_tijd|herinnering|wom_groep|"
                           "rank_dagen|prefix|bijnaam`", ephemeral=True)

    @config.command(name="kanaal", description="Koppel een kanaal aan een soort melding")
    @app_commands.choices(soort=KANAAL_KEUZES)
    async def config_kanaal(self, ctx: commands.Context, soort: str, kanaal: discord.TextChannel) -> None:
        waarde = keuze_waarde(soort, KANAAL_KEUZES)
        if waarde is None:
            opties = ", ".join(k.value for k in KANAAL_KEUZES)
            await ctx.send(f"Onbekende soort '{soort}'. Kies uit: {opties}.", ephemeral=True)
            return
        label = next(k.name for k in KANAAL_KEUZES if k.value == waarde)
        await self.bot.repo.zet_instelling(f"channel_{waarde}", str(kanaal.id))
        await ctx.send(f"{label} is nu {kanaal.mention}.", ephemeral=True)

    @config.command(name="rol", description="Koppel een Discord-rol aan een rank")
    async def config_rol(self, ctx: commands.Context, rank: str, rol: discord.Role) -> None:
        ok = await self.bot.repo.zet_rank_rol(rank, str(rol.id))
        tekst = f"Rank **{rank}** hoort nu bij {rol.mention}." if ok else f"Rank '{rank}' bestaat niet."
        await ctx.send(tekst, ephemeral=True)

    @config_rol.autocomplete("rank")
    async def _rank_autocomplete(self, interaction: discord.Interaction, huidig: str):
        tiers = await self.bot.repo.rank_tiers()
        return [app_commands.Choice(name=t.name, value=t.name)
                for t in tiers if huidig.lower() in t.name.lower()][:25]

    @config.command(name="dagelijkse_tijd", description="Tijd van de dagelijkse event-tussenstand (UU:MM)")
    async def config_tijd(self, ctx: commands.Context, tijd: str) -> None:
        try:
            t = parse_uur_minuut(tijd)
        except EventFout as fout:
            await ctx.send(str(fout), ephemeral=True)
            return
        await self.bot.repo.zet_instelling("daily_update_time", f"{t:%H:%M}")
        await ctx.send(f"Dagelijkse tussenstand komt nu om {t:%H:%M}.", ephemeral=True)

    @config.command(name="herinnering", description="Minuten vóór start/einde van een event voor de herinnering")
    async def config_herinnering(self, ctx: commands.Context, minuten: commands.Range[int, 5, 1440]) -> None:
        await self.bot.repo.zet_instelling("reminder_minutes", minuten)
        await ctx.send(f"Herinneringen komen nu {minuten} minuten van tevoren.",
                                                ephemeral=True)

    @config.command(name="wom_groep", description="Wise Old Man groep-ID")
    async def config_wom(self, ctx: commands.Context, group_id: commands.Range[int, 1]) -> None:
        await self.bot.repo.zet_instelling("wom_group_id", group_id)
        await ctx.send(f"WOM-groep is nu {group_id}.", ephemeral=True)

    @config.command(name="rank_dagen", description="Aantal dagen in de clan nodig voor een automatische rank")
    async def config_rank_dagen(self, ctx: commands.Context, rank: str, dagen: commands.Range[int, 0, 10000]) -> None:
        ok = await self.bot.repo.zet_rank_dagen(rank, dagen)
        tekst = (f"**{rank}** vraagt nu {dagen} dagen." if ok
                 else f"'{rank}' is geen automatische rank.")
        await ctx.send(tekst, ephemeral=True)

    @config_rank_dagen.autocomplete("rank")
    async def _rank_dagen_autocomplete(self, interaction: discord.Interaction, huidig: str):
        tiers = await self.bot.repo.rank_tiers()
        return [app_commands.Choice(name=f"{t.name} ({t.min_days} d)", value=t.name)
                for t in tiers if t.is_auto and huidig.lower() in t.name.lower()][:25]

    @config.command(name="prefix", description="Teken(s) voor prefix-commando's, bijvoorbeeld !")
    @app_commands.describe(prefix="1 tot 5 tekens zonder spaties")
    async def config_prefix(self, ctx: commands.Context, prefix: str) -> None:
        if fout := controleer_prefix(prefix):
            await ctx.send(fout, ephemeral=True)
            return
        await self.bot.repo.zet_instelling("bot_prefix", prefix)
        self.bot.prefix = prefix
        await ctx.send(f"De prefix is nu `{prefix}`. Probeer `{prefix}help`.", ephemeral=True)
        await self.bot.log_staff(f"{ctx.author.mention} zette de prefix op `{prefix}`.")

    @config.command(name="bijnaam", description="Bijnaam van de bot in deze server (leeg = gewone naam)")
    @app_commands.describe(naam="Nieuwe bijnaam; laat leeg om de bijnaam weg te halen")
    async def config_bijnaam(self, ctx: commands.Context, *, naam: str = "") -> None:
        naam = naam.strip()
        if fout := controleer_bijnaam(naam):
            await ctx.send(fout, ephemeral=True)
            return
        await self.bot.repo.zet_instelling("bot_bijnaam", naam or None)
        await self.bot.pas_identiteit_toe(await self.bot.instellingen())
        await ctx.send(f"Mijn bijnaam is nu **{naam}**." if naam else "Bijnaam weggehaald.", ephemeral=True)
        await self.bot.log_staff(f"{ctx.author.mention} zette de bijnaam van de bot op '{naam or '—'}'.")

    # ------------------------------------------------------------------ /help
    @commands.hybrid_command(name="help", description="Uitleg over alle commands")
    async def help(self, ctx: commands.Context) -> None:
        e = embed("Hulp bij de Vrienden van Varrock-bot",
                  f"Elk commando werkt met `/` én met de prefix `{self.bot.prefix}` "
                  f"(bijvoorbeeld `{self.bot.prefix}mijnrank`). Tekst met spaties bij de prefix tussen "
                  "aanhalingstekens.")
        e.add_field(name="Voor leden", inline=False, value=(
            "`/koppel <rsn>` — koppel je OSRS-naam aan je Discord\n"
            "`/ontkoppel` — haal je koppeling weg\n"
            "`/mijnrank` — zie je rank en wanneer de volgende komt\n"
            "`/event lijst` · `/event stand` — bekijk events en de stand\n"
            "`/leaderboard` — wie won de meeste BOTW's en SOTW's\n"
            "`/regels` — de clanregels\n"
            "`/status` · `/help`"
        ))
        e.add_field(name="Voor staff", inline=False, value=(
            "`/sync` — WOM-leden en levels nu synchroniseren\n"
            "`/rankcheck` — ranks nu controleren\n"
            "`/zet_joindatum` · `/zet_rank` · `/koppel_lid` — leden handmatig bijwerken\n"
            "`/event nieuw` · `/event annuleer` — BOTW/SOTW plannen of annuleren\n"
            "`/welkom_test` — welkomstbericht naar je eigen DM\n"
            "`/testmodus` — testmodus aan/uit\n"
            "`/config kanaal|rol|dagelijkse_tijd|herinnering|wom_groep|rank_dagen|prefix|bijnaam`"
        ))
        await ctx.send(embed=e, ephemeral=True)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Admin(bot))
