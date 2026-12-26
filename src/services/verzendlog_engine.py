"""Verzendlog: maakt van een Discord-bericht van de bot de leesbare tekst voor het dashboard."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

# Zolang blijft een verstuurd bericht in het log staan; daarna ruimt de bot het op.
BEWAAR_DAGEN = 90
MAX_TEKST = 8000


def bericht_tekst(inhoud: str | None, embeds: Iterable[Mapping[str, Any]] = (),
                  bijlagen: Iterable[str] = ()) -> str:
    """Alles wat de ontvanger las: de tekst, de embeds (als `dict`) en de namen van de bijlagen."""
    delen = [inhoud or ""]
    for e in embeds:
        if e.get("type", "rich") != "rich":  # Discords eigen linkvoorbeeld, geen tekst van de bot
            continue
        regels = [(e.get("author") or {}).get("name"), f"**{e['title']}**" if e.get("title") else None,
                  e.get("description")]
        for veld in e.get("fields") or []:
            regels.append(f"**{veld.get('name', '')}**\n{veld.get('value', '')}")
        regels.append((e.get("footer") or {}).get("text"))
        delen.append("\n".join(r for r in regels if r))
    delen.append("\n".join(f"📎 {naam}" for naam in bijlagen))
    return "\n\n".join(d.strip() for d in delen if d and d.strip())[:MAX_TEKST]
