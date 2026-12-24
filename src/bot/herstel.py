"""Meldingen die halverwege bleven hangen: de bot claimde ze, maar weet niet of het bericht in Discord kwam.

Dat gebeurt bij een herstart, een time-out of een databasestoring tussen claimen en bevestigen. Voor de bot
opnieuw post, zoekt hij in het kanaal naar zijn eigen bericht: zo verdwijnt er niets en komt er niets dubbel.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Collection
from datetime import datetime, timedelta
from typing import Any

import discord

log = logging.getLogger(__name__)

WACHT = timedelta(minutes=5)  # zo lang kan posten (met Gemini en WOM ervoor) nog gewoon bezig zijn


class Onbekend(Exception):
    """De bot kan niet nagaan of het bericht er staat, bijvoorbeeld omdat hij de geschiedenis niet mag lezen."""


def bericht_tekst(bericht: Any) -> str:
    delen = [bericht.content or ""]
    for e in bericht.embeds:
        delen += [e.title or "", e.description or "", *(f"{v.name} {v.value}" for v in e.fields)]
    return "\n".join(delen)


async def zoek_bericht(bot: Any, kanaal_id: int | None, sinds: datetime, bevat: Collection[str],
                       behalve: Collection[str] = (), gedeeld: bool = False,
                       past: Callable[[str], bool] | None = None) -> discord.Message | None:
    """Het eigen bericht van de bot na `sinds` waar alle stukken uit `bevat` in staan, of None.

    `gedeeld`: meerdere meldingen horen in één bericht (rank-ups per dag). Anders telt een bericht dat al bij een
    andere melding hoort niet mee."""
    kanaal = await bot._kanaal(kanaal_id)
    if kanaal is None:
        raise Onbekend("kanaal niet gevonden")
    try:
        async for m in kanaal.history(after=sinds, limit=200, oldest_first=True):
            if bot.user is None or m.author.id != bot.user.id or str(m.id) in behalve:
                continue
            tekst = bericht_tekst(m)
            if not all(b in tekst for b in bevat) or (past is not None and not past(tekst)):
                continue
            if gedeeld or not await bot.repo.meldingen_op_bericht(str(m.id)):
                return m
    except discord.Forbidden as fout:
        raise Onbekend("geen recht om de geschiedenis te lezen") from fout
    return None


async def geef_op(bot: Any, claim: dict[str, Any], wat: str, reden: Exception) -> None:
    """Niet na te gaan: liever één keer staff laten kijken dan een dubbel bericht."""
    await bot.repo.markeer_niet_gepost(claim["dedupe_key"])
    await bot.log_staff(f"⚠️ {wat} bleef hangen en ik kan niet zien of het bericht er staat ({reden}). "
                        "Kijk even in Discord en plaats het zo nodig zelf.", niveau="waarschuwing")
