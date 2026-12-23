"""Knoppen en formulieren in Discord.

- `DeelKnop`: een antwoord dat eerst alleen voor jou is, met een knop "Delen in kanaal".
- `Snelmenu`: het menu van /vvv; elke knop geeft een antwoord dat alleen jij ziet.
- `MeedoenKnop`: blijvende knop "Ik doe mee" onder een aankondiging; het event staat in de custom_id.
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

    def __init__(self, koppel: Callable[[discord.abc.User, str], Awaitable[str]]) -> None:
        super().__init__()
        self.koppel = koppel

    async def on_submit(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            boodschap = await self.koppel(interaction.user, str(self.rsn.value).strip())
        except Exception:  # noqa: BLE001 - het lid krijgt een nette melding, de fout gaat naar de log
            log.exception("Koppelen via de knop mislukt")
            boodschap = "Koppelen lukte even niet. Probeer het zo opnieuw, of gebruik `/koppel`."
        await interaction.followup.send(boodschap, ephemeral=True, allowed_mentions=GEEN_MENTIONS)


class KoppelKnop(discord.ui.View):
    """Blijft werken na een herstart van de bot (vaste custom_id, geen timeout)."""

    def __init__(self, koppel: Callable[[discord.abc.User, str], Awaitable[str]]) -> None:
        super().__init__(timeout=None)
        self.koppel = koppel

    @discord.ui.button(label="Koppel je RSN", emoji="🔗", style=discord.ButtonStyle.primary, custom_id=KOPPEL_ID)
    async def openen(self, interaction: discord.Interaction, knop: discord.ui.Button) -> None:
        await interaction.response.send_modal(KoppelFormulier(self.koppel))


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
