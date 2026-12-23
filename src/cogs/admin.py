"""Beheer: status, testmodus, config en help. Dun: alleen invoer en weergave.

Alle commando's zijn hybride: `/status` en `!status` (met de ingestelde prefix) doen hetzelfde.
"""

from __future__ import annotations

from datetime import datetime, timezone

import discord
from discord import app_commands
from discord.ext import commands

from src.bot.commando import beheer, is_staff_lid, keuze_waarde, rechten_van
from src.bot.vvv_bot import VvvBot, embed
from src.services.event_engine import lokale_tijd_tekst
from src.services.instellingen import FEATURES, controleer_bijnaam, controleer_prefix

KANAAL_KEUZES = [
    app_commands.Choice(name="#gz (99's en max)", value="gz"),
    app_commands.Choice(name="#events", value="events"),
    app_commands.Choice(name="#ranks", value="ranks"),
    app_commands.Choice(name="#welkom (als DM's dicht staan)", value="welkom"),
    app_commands.Choice(name="#bingo (screenshots en kaarten)", value="bingo"),
    app_commands.Choice(name="#koppelen (nieuwe leden, voor staff)", value="koppelen"),
    app_commands.Choice(name="#bot-logs", value="bot_logs"),
    app_commands.Choice(name="#test (testmodus)", value="test"),
]


def _iso(waarde: str) -> datetime:
    return datetime.fromisoformat(str(waarde).replace("Z", "+00:00"))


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
        events = await self.bot.repo.alle_open_events()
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
                f"[{ev['type']}] **{ev['title']}** · "
                + (f"eindigt {lokale_tijd_tekst(_iso(ev['ends_at']), inst.timezone)}" if _iso(ev["starts_at"]) <= nu
                   else f"start {lokale_tijd_tekst(_iso(ev['starts_at']), inst.timezone)}")
                for ev in events[:5]))
        await ctx.send(embed=e, ephemeral=True)

    # ------------------------------------------------------------------ /testmodus
    @commands.hybrid_command(name="testmodus", description="(Beheer) Testmodus aan/uit")
    @app_commands.describe(aan="Aan: meldingen naar het testkanaal en geen rolwijzigingen")
    @beheer
    async def testmodus(self, ctx: commands.Context, aan: bool) -> None:
        await self.bot.repo.zet_instelling("test_mode", aan)
        tekst = ("🧪 Testmodus staat **aan**: meldingen gaan naar het testkanaal en ik pas geen rollen aan."
                 if aan else
                 "✅ Testmodus staat **uit**: meldingen gaan naar de echte kanalen en rollen worden toegekend.")
        await ctx.send(tekst, ephemeral=True)
        await self.bot.log_staff(f"{ctx.author.display_name} zette de testmodus {'aan' if aan else 'uit'}.")

    # ------------------------------------------------------------------ /config
    @commands.hybrid_group(name="config", description="(Beheer) Instellingen")
    @beheer
    async def config(self, ctx: commands.Context) -> None:
        # Alleen bij prefix-gebruik zonder subcommando (`!config`).
        if ctx.invoked_subcommand is None:
            await ctx.send(f"Gebruik: `{ctx.clean_prefix}config kanaal|rol|herinnering|wom_groep|"
                           "rank_dagen|prefix|bijnaam`", ephemeral=True)

    @config.command(name="kanaal", description="Kanaal per soort melding")
    @app_commands.choices(soort=KANAAL_KEUZES)
    @beheer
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
    @beheer
    async def config_rol(self, ctx: commands.Context, rank: str, rol: discord.Role) -> None:
        ok = await self.bot.repo.zet_rank_rol(rank, str(rol.id))
        tekst = f"Rank **{rank}** hoort nu bij {rol.mention}." if ok else f"Rank '{rank}' bestaat niet."
        await ctx.send(tekst, ephemeral=True)

    @config_rol.autocomplete("rank")
    async def _rank_autocomplete(self, interaction: discord.Interaction, huidig: str):
        tiers = await self.bot.repo.rank_tiers()
        return [app_commands.Choice(name=t.name, value=t.name)
                for t in tiers if huidig.lower() in t.name.lower()][:25]

    @config.command(name="herinnering", description="Herinnering: minuten vooraf")
    @beheer
    async def config_herinnering(self, ctx: commands.Context, minuten: commands.Range[int, 5, 1440]) -> None:
        await self.bot.repo.zet_instelling("reminder_minutes", minuten)
        await ctx.send(f"Herinneringen komen nu {minuten} minuten van tevoren.",
                                                ephemeral=True)

    @config.command(name="wom", aliases=["wom_groep"], description="WOM-groep-ID")
    @beheer
    async def config_wom(self, ctx: commands.Context, group_id: commands.Range[int, 1]) -> None:
        await self.bot.repo.zet_instelling("wom_group_id", group_id)
        await ctx.send(f"WOM-groep is nu {group_id}.", ephemeral=True)

    @config.command(name="dagen", aliases=["rank_dagen"], description="Dagen nodig per rank")
    @beheer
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
    @beheer
    async def config_prefix(self, ctx: commands.Context, prefix: str) -> None:
        if fout := controleer_prefix(prefix):
            await ctx.send(fout, ephemeral=True)
            return
        await self.bot.repo.zet_instelling("bot_prefix", prefix)
        self.bot.prefix = prefix
        await ctx.send(f"De prefix is nu `{prefix}`. Probeer `{prefix}help`.", ephemeral=True)
        await self.bot.log_staff(f"{ctx.author.display_name} zette de prefix op `{prefix}`.")

    @config.command(name="bijnaam", description="Bijnaam van de bot")
    @app_commands.describe(naam="Nieuwe bijnaam; laat leeg om de bijnaam weg te halen")
    @beheer
    async def config_bijnaam(self, ctx: commands.Context, *, naam: str = "") -> None:
        naam = naam.strip()
        if fout := controleer_bijnaam(naam):
            await ctx.send(fout, ephemeral=True)
            return
        await self.bot.repo.zet_instelling("bot_bijnaam", naam or None)
        await self.bot.pas_identiteit_toe(await self.bot.instellingen())
        await ctx.send(f"Mijn bijnaam is nu **{naam}**." if naam else "Bijnaam weggehaald.", ephemeral=True)
        await self.bot.log_staff(f"{ctx.author.display_name} zette de bijnaam van de bot op '{naam or '—'}'.")

    # ------------------------------------------------------------------ /help
    @commands.hybrid_command(name="help", description="Alle commands")
    async def help(self, ctx: commands.Context) -> None:
        await ctx.send(**await self.help_inhoud(ctx.author), ephemeral=True)

    async def help_inhoud(self, gebruiker: discord.abc.User) -> dict:
        """Opgebouwd uit de commandolijst zelf, dus nooit verouderd. Staff ziet ook het staffdeel."""
        p = self.bot.prefix
        staff_lid = await is_staff_lid(self.bot, gebruiker)
        beheerder = isinstance(gebruiker, discord.Member) and gebruiker.guild_permissions.manage_guild
        groepen: dict[str, list[str]] = {"leden": [], "staff": [], "beheer": []}
        for naam, cmd in help_regels(self.bot.commands):
            groepen[cmd].append(naam)
        e = embed("Commands", f"Werkt met `/` en met `{p}` (bv. `{p}mijnrank`). Snelmenu: `/vvv`.")
        for titel, sleutel, zichtbaar in (("Leden", "leden", True), ("Staff", "staff", staff_lid),
                                          ("Beheer", "beheer", beheerder)):
            if zichtbaar:
                for i, blok in enumerate(veld_blokken(groepen[sleutel])):
                    e.add_field(name=titel if i == 0 else f"{titel} (vervolg)", inline=False, value=blok)
        return {"embed": e}


def veld_blokken(regels: list[str], max_tekens: int = 1024) -> list[str]:
    """Regels verdeeld over embed-velden van hooguit `max_tekens` (Discord-limiet)."""
    blokken: list[str] = []
    for regel in regels:
        regel = regel[:max_tekens]
        if blokken and len(blokken[-1]) + 1 + len(regel) <= max_tekens:
            blokken[-1] += "\n" + regel
        else:
            blokken.append(regel)
    return blokken


def _omschrijving(cmd: commands.Command) -> str:
    tekst = (cmd.description or cmd.short_doc or "").strip()
    for voorvoegsel in ("(Staff) ", "(Beheer) "):
        tekst = tekst.removeprefix(voorvoegsel)
    return tekst


def help_regels(commandos) -> list[tuple[str, str]]:
    """(regel, groep) per commando, op naam gesorteerd; subcommando's van een groep apart.

    De groep volgt de rechten van het commando zelf, of anders van de groep erboven."""
    uit: list[tuple[str, str, str]] = []
    for cmd in commandos:
        if cmd.hidden or cmd.name == "help":
            continue
        groep_rechten = rechten_van(cmd)
        if isinstance(cmd, commands.Group):
            for sub in cmd.commands:
                if sub.hidden:
                    continue
                r = rechten_van(sub) or groep_rechten
                uit.append((f"{cmd.name} {sub.name}", f"`/{cmd.name} {sub.name}` · {_omschrijving(sub)}",
                            {"staff": "staff", "beheer": "beheer"}.get(r or "", "leden")))
            # Een groep met een eigen standaardactie (bv. /bingo) staat er ook zelf in.
            if fallback := getattr(cmd, "fallback", None):
                uit.append((f"{cmd.name} {fallback}", f"`/{cmd.name} {fallback}` · {_omschrijving(cmd)}",
                            {"staff": "staff", "beheer": "beheer"}.get(groep_rechten or "", "leden")))
            continue
        r = groep_rechten
        uit.append((cmd.name, f"`/{cmd.name}` · {_omschrijving(cmd)}",
                    {"staff": "staff", "beheer": "beheer"}.get(r or "", "leden")))
    return [(regel, groep) for _, regel, groep in sorted(uit)]


async def setup(bot: VvvBot) -> None:
    await bot.add_cog(Admin(bot))
