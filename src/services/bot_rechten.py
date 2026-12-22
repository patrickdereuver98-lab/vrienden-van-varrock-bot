"""Welke Discord-rechten de bot in de server nodig heeft. Puur, voor het dashboard (Bot > Status)."""

from __future__ import annotations

from collections.abc import Callable

# Een recht is er als minstens één van de vlaggen aan staat (Discord splitste "vastzetten" af).
NODIG: dict[str, tuple[str, ...]] = {
    "Kanalen bekijken": ("view_channel",),
    "Berichten sturen": ("send_messages",),
    "Links insluiten": ("embed_links",),
    "Bestanden bijvoegen": ("attach_files",),
    "Berichtgeschiedenis lezen": ("read_message_history",),
    "Reacties toevoegen": ("add_reactions",),
    "Berichten vastzetten": ("pin_messages",),
    "Rollen beheren": ("manage_roles",),
    "Kanalen beheren": ("manage_channels",),
    "Evenementen maken": ("create_events", "manage_events"),
}


def ontbrekend(heeft: Callable[[str], bool]) -> list[str]:
    """Namen (zoals in Discord) van de rechten die de bot mist. `heeft(vlag)` zegt of een recht aan staat."""
    return [naam for naam, vlaggen in NODIG.items() if not any(heeft(v) for v in vlaggen)]
