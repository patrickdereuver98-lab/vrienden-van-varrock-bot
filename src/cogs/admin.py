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
    app_commands.Choice(name="#bingo (screenshots en kaarten)", value="bingo"),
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
    @commands.hybrid_command(name="status", description="Status van de bot")
    async def status(self, ctx: commands.Context) -> None:
        await ctx.defer(ephemeral=True)
        inst = await self.bot.instellingen()
        events = await self.bot.repo.lopende_events()
        nu = datetime.now(timezone.utc)

        sync = (lokale_tijd_tekst(datetime.fromisoformat(inst.last_wom_sync), inst.timezone)
                if inst.last_wom_sync else "nog niet")
        regels = [
            f"🟢 Online · {self.bot.latency * 1000:.0f} ms · up {_duur((nu - self.bot.gestart_op).total_seconds())}",
            f"{'🧪 Testmodus aan' if inst.test_mode else '✅ Testmodus uit'} · "
            f"AI {'aan' if self.bot.gemini.actief else 'uit'}",
            f"🔄 Laatste sync: {sync}",
        ]
        ontbreekt = [k for k, v in inst.kanalen.items() if not v]
        if inst.test_mode and "test" in ontbreekt:
            regels.append("⚠️ Geen testkanaal: de bot post nu nergens. Zet het met `config kanaal`.")
        elif ontbreekt:
            regels.append(f"⚠️ Geen kanaal voor: {', '.join(ontbreekt)}")
        uit = [k for k in FEATURES if not inst.aan(k)]
        if uit:
            regels.append(f"⛔ Uit: {', '.join(uit)}")
        e = embed("Status", "\n".join(regels))
        if events:
            e.add_field(name="Events", inline=False, value="\n".join(
                f"**{ev['title']}** · eindigt {lokale_tijd_tekst(datetime.fromisoformat(ev['ends_at']), inst.timezone)}"
                for ev in events[:5]))
        await ctx.send(embed=e, ephemeral=True)

    # ------------------------------------------------------------------ /testmodus
    @commands.hybrid_command(name="testmodus", description="(Staff) Testmodus aan/uit")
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
    @commands.hybrid_group(name="config", description="(Staff) Instellingen")
    @staff
    async def config(self, ctx: commands.Context) -> None:
        # Alleen bij prefix-gebruik zonder subcommando (`!config`).
        if ctx.invoked_subcommand is None:
            await ctx.send(f"Gebruik: `{ctx.clean_prefix}config kanaal|rol|dagelijkse_tijd|herinnering|wom_groep|"
                           "rank_dagen|prefix|bijnaam`", ephemeral=True)

    @config.command(name="kanaal", description="Kanaal per soort melding")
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

    @config.command(name="rol", description="Discord-rol per rank")
    async def config_rol(self, ctx: commands.Context, rank: str, rol: discord.Role) -> None:
        ok = await self.bot.repo.zet_rank_rol(rank, str(rol.id))
        tekst = f"Rank **{rank}** hoort nu bij {rol.mention}." if ok else f"Rank '{rank}' bestaat niet."
        await ctx.send(tekst, ephemeral=True)

    @config_rol.autocomplete("rank")
    async def _rank_autocomplete(self, interaction: discord.Interaction, huidig: str):
        tiers = await self.bot.repo.rank_tiers()
        return [app_commands.Choice(name=t.name, value=t.name)
                for t in tiers if huidig.lower() in t.name.lower()][:25]

    @config.command(name="tijd", aliases=["dagelijkse_tijd"], description="Tijd dagelijkse tussenstand (UU:MM)")
    async def config_tijd(self, ctx: commands.Context, tijd: str) -> None:
        try:
            t = parse_uur_minuut(tijd)
        except EventFout as fout:
            await ctx.send(str(fout), ephemeral=True)
            return
        await self.bot.repo.zet_instelling("daily_update_time", f"{t:%H:%M}")
        await ctx.send(f"Dagelijkse tussenstand komt nu om {t:%H:%M}.", ephemeral=True)

    @config.command(name="herinnering", description="Herinnering: minuten vooraf")
    async def config_herinnering(self, ctx: commands.Context, minuten: commands.Range[int, 5, 1440]) -> None:
        await self.bot.repo.zet_instelling("reminder_minutes", minuten)
        await ctx.send(f"Herinneringen komen nu {minuten} minuten van tevoren.",
                                                ephemeral=True)

    @config.command(name="wom", aliases=["wom_groep"], description="WOM-groep-ID")
    async def config_wom(self, ctx: commands.Context, group_id: commands.Range[int, 1]) -> None:
        await self.bot.repo.zet_instelling("wom_group_id", group_id)
        await ctx.send(f"WOM-groep is nu {group_id}.", ephemeral=True)

    @config.command(name="dagen", aliases=["rank_dagen"], description="Dagen nodig per rank")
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

    @config.command(name="prefix", description="Prefix, bv. !")
    @app_commands.describe(prefix="1 tot 5 tekens zonder spaties")
    async def config_prefix(self, ctx: commands.Context, prefix: str) -> None:
        if fout := controleer_prefix(prefix):
            await ctx.send(fout, ephemeral=True)
            return
        await self.bot.repo.zet_instelling("bot_prefix", prefix)
        self.bot.prefix = prefix
        await ctx.send(f"De prefix is nu `{prefix}`. Probeer `{prefix}help`.", ephemeral=True)
        await self.bot.log_staff(f"{ctx.author.mention} zette de prefix op `{prefix}`.")

    @config.command(name="bijnaam", description="Bijnaam van de bot")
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
    @commands.hybrid_command(name="help", description="Alle commands")
    async def help(self, ctx: commands.Context) -> None:
        p = self.bot.prefix
        e = embed("Commands", f"Werkt met `/` en met `{p}` (bv. `{p}mijnrank`).")
        e.add_field(name="Leden", inline=False, value=(
            "`koppel` · `ontkoppel` · `mijnrank`\n"
            "`event lijst` · `event stand`\n"
            "`top` · `regels` · `status`"
        ))
        e.add_field(name="Staff", inline=False, value=(
            "`sync` · `rankcheck` · `testmodus`\n"
            "`event nieuw` · `event bericht` · `event annuleer`\n"
            "`koppellid` · `joindatum` · `zetrank`\n"
            "`poll` · `welkomtest` · `config …`"
        ))
        await ctx.send(embed=e, ephemeral=True)


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Admin(bot))
