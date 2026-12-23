"""Knoppen en formulieren in Discord.

- `DeelKnop`: een antwoord dat eerst alleen voor jou is, met een knop "Delen in kanaal".
- `Snelmenu`: het menu van /vvv; elke knop geeft een antwoord dat alleen jij ziet.
- `MeedoenKnop`: blijvende knop "Ik doe mee" onder een aankondiging; het event staat in de custom_id.
- `KiesKnop`: blijvende knop "Zelf kiezen" onder het bericht over een nieuw clanlid (staff kiest wie het is).
- `LandingKnoppen`: blijvende knoppen onder het landingsbericht (regels accepteren met RSN, en een ticket).
- `KoppelKnop`: blijvende knop "Koppel je RSN" onder het welkomstbericht; opent een formulier.

Inhoud komt als dict met `content`, `embed` en/of `file` (een `Inhoud`). Bestanden worden per keer
opnieuw gemaakt, want Discord kan een `discord.File` maar één keer versturen. Valt er niets te tonen
(geen bingo, geen events), dan gooit de maker `GeenInhoud` met de melding; die krijg je dan zonder knop.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

import discord
from discord.ext import commands

log = logging.getLogger(__name__)

Inhoud = dict[str, Any]
Maker = Callable[[], Awaitable[Inhoud]]
GEEN_MENTIONS = discord.AllowedMentions.none()
KOPPEL_ID = "vvv:koppel"
LANDING_ID = "vvv:landing"


class GeenInhoud(Exception):
    """Niets om te tonen of te delen; de tekst is de melding voor het lid."""


class _AlleenAanroeper(discord.ui.View):
    """Alleen wie het commando gebruikte kan de knoppen indrukken."""

    def __init__(self, eigenaar_id: int, timeout: float) -> None:
        super().__init__(timeout=timeout)
        self.eigenaar_id = eigenaar_id

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id == self.eigenaar_id:
            return True
        await interaction.response.send_message("Deze knoppen zijn van iemand anders. Gebruik zelf het commando.",
                                                ephemeral=True)
        return False


class DeelKnop(_AlleenAanroeper):
    def __init__(self, eigenaar_id: int, maak: Maker) -> None:
        super().__init__(eigenaar_id, timeout=900)
        self.maak = maak

    @discord.ui.button(label="Delen in kanaal", emoji="📢", style=discord.ButtonStyle.secondary)
    async def delen(self, interaction: discord.Interaction, knop: discord.ui.Button) -> None:
        rechten = interaction.permissions
        in_draad = isinstance(interaction.channel, discord.Thread)
        mag = rechten.send_messages_in_threads if in_draad else rechten.send_messages
        if interaction.guild is not None and not mag:
            await interaction.response.send_message(
                "Je kunt in dit kanaal zelf niet schrijven, dus delen kan hier niet.", ephemeral=True)
            return
        knop.disabled = True
        knop.label = "Gedeeld"
        await interaction.response.edit_message(view=self)
        try:
            await interaction.followup.send(**await self.maak(), allowed_mentions=GEEN_MENTIONS)
        except GeenInhoud as leeg:
            await interaction.followup.send(str(leeg), ephemeral=True)
        except discord.HTTPException:
            log.warning("Delen in kanaal mislukt", exc_info=True)
            await interaction.followup.send("Delen lukte niet. Probeer het zo opnieuw.", ephemeral=True)
        self.stop()


async def stuur_met_delen(ctx: commands.Context, maak: Maker) -> None:
    """Slash: alleen voor jou, met een knop om het in het kanaal te delen. Prefix: gewoon in het kanaal."""
    await ctx.defer(ephemeral=True)
    try:
        inhoud = await maak()
    except GeenInhoud as leeg:
        await ctx.send(str(leeg), ephemeral=True)
        return
    if ctx.interaction is None:
        await ctx.send(**inhoud, allowed_mentions=GEEN_MENTIONS)
        return
    await ctx.send(**inhoud, ephemeral=True, view=DeelKnop(ctx.author.id, maak), allowed_mentions=GEEN_MENTIONS)


@dataclass(frozen=True)
class MenuKeuze:
    label: str
    emoji: str
    maak: Callable[[discord.abc.User], Awaitable[Inhoud]]


class _MenuKnop(discord.ui.Button):
    def __init__(self, keuze: MenuKeuze, rij: int) -> None:
        super().__init__(label=keuze.label, emoji=keuze.emoji, style=discord.ButtonStyle.secondary, row=rij)
        self.keuze = keuze

    async def callback(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            inhoud = await self.keuze.maak(interaction.user)
        except GeenInhoud as leeg:
            inhoud = {"content": str(leeg)}
        except Exception:  # noqa: BLE001 - het lid krijgt een nette melding, de fout gaat naar de log
            log.exception("Snelmenu %s mislukt", self.keuze.label)
            inhoud = {"content": "Dat lukte even niet. Probeer het zo opnieuw."}
        await interaction.followup.send(**inhoud, ephemeral=True, allowed_mentions=GEEN_MENTIONS)


class Snelmenu(_AlleenAanroeper):
    def __init__(self, eigenaar_id: int, keuzes: list[MenuKeuze]) -> None:
        super().__init__(eigenaar_id, timeout=600)
        for i, k in enumerate(keuzes[:25]):
            self.add_item(_MenuKnop(k, rij=i // 3))


class KoppelFormulier(discord.ui.Modal, title="Koppel je RSN"):
    rsn = discord.ui.TextInput(label="Je in-game naam (RSN)", placeholder="Precies zoals in de clan",
                               min_length=1, max_length=12)

    bij_fout = "Koppelen lukte even niet. Probeer het zo opnieuw, of gebruik `/koppel`."

    def __init__(self, koppel: Callable[[discord.abc.User, str], Awaitable[str]]) -> None:
        super().__init__()
        self.koppel = koppel

    async def on_submit(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            boodschap = await self.koppel(interaction.user, str(self.rsn.value).strip())
        except Exception:  # noqa: BLE001 - het lid krijgt een nette melding, de fout gaat naar de log
            log.exception("Koppelen via de knop mislukt")
            boodschap = self.bij_fout
        await interaction.followup.send(boodschap, ephemeral=True, allowed_mentions=GEEN_MENTIONS)


class KoppelKnop(discord.ui.View):
    """Blijft werken na een herstart van de bot (vaste custom_id, geen timeout)."""

    def __init__(self, koppel: Callable[[discord.abc.User, str], Awaitable[str]]) -> None:
        super().__init__(timeout=None)
        self.koppel = koppel

    @discord.ui.button(label="Koppel je RSN", emoji="🔗", style=discord.ButtonStyle.primary, custom_id=KOPPEL_ID)
    async def openen(self, interaction: discord.Interaction, knop: discord.ui.Button) -> None:
        await interaction.response.send_modal(KoppelFormulier(self.koppel))


class LandingFormulier(KoppelFormulier, title="Regels accepteren"):
    """Zelfde formulier met een verplicht RSN-veld; versturen betekent akkoord met de regels."""

    bij_fout = "Dat lukte even niet. Klik zo nog eens op de knop, of maak een ticket aan."


class LandingKnoppen(discord.ui.View):
    """Blijft werken na een herstart. Een knop met een link heeft geen custom_id nodig."""

    def __init__(self, accepteer: Callable[[discord.abc.User, str], Awaitable[str]],
                 ticket_url: str | None = None) -> None:
        super().__init__(timeout=None)
        self.accepteer = accepteer
        if ticket_url:
            self.add_item(discord.ui.Button(label="Problemen? Maak een ticket aan", emoji="📩", url=ticket_url))

    @discord.ui.button(label="Ik accepteer de regels", emoji="✅", style=discord.ButtonStyle.success,
                       custom_id=LANDING_ID)
    async def openen(self, interaction: discord.Interaction, knop: discord.ui.Button) -> None:
        await interaction.response.send_modal(LandingFormulier(self.accepteer))


class MeedoenKnop(discord.ui.DynamicItem[discord.ui.Button],
                  template=r"vvv:meedoen:(?P<event>[0-9a-f-]{36})"):
    """Blijft werken na een herstart (`bot.add_dynamic_items`). De cog Events doet het werk."""

    def __init__(self, event_id: str) -> None:
        super().__init__(discord.ui.Button(label="Ik doe mee", emoji="🙋", style=discord.ButtonStyle.success,
                                           custom_id=f"vvv:meedoen:{event_id}"))
        self.event_id = event_id

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: discord.ui.Item,
                             match: re.Match[str], /) -> MeedoenKnop:
        return cls(match["event"])

    async def callback(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer()
        cog = interaction.client.get_cog("Events")  # type: ignore[attr-defined]
        try:
            if cog is None:
                raise RuntimeError("cog Events is niet geladen")
            boodschap = await cog.wissel_deelname(interaction, self.event_id)
        except Exception:  # noqa: BLE001 - het lid krijgt een nette melding, de fout gaat naar de log
            log.exception("Aanmelden voor event %s mislukt", self.event_id)
            boodschap = "Dat lukte even niet. Probeer het zo opnieuw."
        await interaction.followup.send(boodschap, ephemeral=True, allowed_mentions=GEEN_MENTIONS)


def meedoen_view(event_id: str) -> discord.ui.View:
    view = discord.ui.View(timeout=None)
    view.add_item(MeedoenKnop(event_id))
    return view


class KiesKnop(discord.ui.DynamicItem[discord.ui.Button],
               template=r"vvv:koppelkies:(?P<lid>[0-9a-f-]{36})"):
    """Blijft werken na een herstart. De cog KoppelVoorstel doet het werk en controleert of je staff bent."""

    def __init__(self, member_id: str) -> None:
        super().__init__(discord.ui.Button(label="Zelf kiezen", emoji="🔎", style=discord.ButtonStyle.secondary,
                                           custom_id=f"vvv:koppelkies:{member_id}"))
        self.member_id = member_id

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: discord.ui.Item,
                             match: re.Match[str], /) -> KiesKnop:
        return cls(match["lid"])

    async def callback(self, interaction: discord.Interaction) -> None:
        cog = interaction.client.get_cog("KoppelVoorstel")  # type: ignore[attr-defined]
        if cog is None or not await cog.mag_kiezen(interaction.user):
            await interaction.response.send_message("Alleen staff kan leden koppelen.", ephemeral=True)
            return
        await interaction.response.send_message("Wie in Discord is dit? Typ een naam om te zoeken.",
                                                view=KiesLid(cog.kies, self.member_id), ephemeral=True)


class KiesLid(discord.ui.View):
    """Zoekveld met iedereen in de server; alleen zichtbaar voor wie op "Zelf kiezen" klikte."""

    def __init__(self, kies: Callable[[discord.abc.User, str, discord.abc.User], Awaitable[str]],
                 member_id: str) -> None:
        super().__init__(timeout=300)
        self.kies = kies
        self.member_id = member_id

    @discord.ui.select(cls=discord.ui.UserSelect, placeholder="Zoek een Discord-lid")
    async def gekozen(self, interaction: discord.Interaction, keuze: discord.ui.UserSelect) -> None:
        await interaction.response.defer()
        try:
            boodschap = await self.kies(interaction.user, self.member_id, keuze.values[0])
        except Exception:  # noqa: BLE001 - staff krijgt een nette melding, de fout gaat naar de log
            log.exception("Zelf kiezen bij koppelen mislukt")
            boodschap = "Koppelen lukte even niet. Probeer het zo opnieuw."
        await interaction.edit_original_response(content=boodschap, view=None, allowed_mentions=GEEN_MENTIONS)


def kies_view(member_id: str) -> discord.ui.View:
    view = discord.ui.View(timeout=None)
    view.add_item(KiesKnop(member_id))
    return view
