"""Drops via Dink, een RuneLite-plugin die bij een drop zelf een bericht met screenshot via een webhook plaatst.

Een webhookbericht is na te maken en zegt niet van wie het Discord-account is. Daarom leest dit alleen de RSN, de
tekst en het plaatje; goedkeuren doet staff altijd zelf (zie DropEventService). Geen Discord-code.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

import httpx

from src.services.osrs import normaliseer_rsn

log = logging.getLogger(__name__)

CDN = frozenset({"cdn.discordapp.com", "media.discordapp.net"})
_RSN = re.compile(r"[A-Za-z0-9 _\-\u00a0]{1,12}")


@dataclass(frozen=True)
class DinkDrop:
    rsn: str
    plaatje: str  # adres bij Discord zelf
    items: tuple[str, ...]  # items van dit event die in de tekst staan


def _plat(tekst: str) -> str:
    return " ".join(tekst.replace("’", "'").lower().split())


def lees_dink(embeds: Iterable[Mapping[str, Any]], items: Iterable[str]) -> DinkDrop | None:
    """De drop uit een Dink-bericht, of None als er geen RSN, geen screenshot of geen item van dit event in staat."""
    zoek = {i: _plat(i) for i in items if i.strip()}
    for e in embeds:
        rsn = str((e.get("author") or {}).get("name") or "").strip()
        plaatje = str((e.get("image") or {}).get("url") or "")
        if not _RSN.fullmatch(rsn) or not normaliseer_rsn(rsn) or not _van_discord(plaatje):
            continue
        velden = " ".join(f"{v.get('name', '')} {v.get('value', '')}" for v in e.get("fields") or [])
        tekst = _plat(f"{e.get('title') or ''} {e.get('description') or ''} {velden}")
        if gevonden := tuple(i for i, plat in zoek.items() if plat in tekst):
            return DinkDrop(rsn, plaatje, gevonden)
    return None


def _van_discord(adres: str) -> bool:
    try:
        delen = urlsplit(adres)
        return delen.scheme == "https" and delen.netloc in CDN
    except ValueError:
        return False


async def haal_plaatje(adres: str, soorten: Iterable[str], maximum: int, timeout: float = 15.0) -> tuple[bytes, str]:
    """Het screenshot en zijn soort. ValueError als het geen bruikbaar plaatje bij Discord is."""
    if not _van_discord(adres):
        raise ValueError("geen plaatje bij Discord")
    async with (httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client,
                client.stream("GET", adres) as res):
        res.raise_for_status()
        mime = res.headers.get("content-type", "").split(";")[0]
        if mime not in set(soorten):
            raise ValueError(f"onbekend soort bestand: {mime}")
        data = bytearray()
        async for deel in res.aiter_bytes():
            data += deel
            if len(data) > maximum:
                raise ValueError("plaatje te groot")
        return bytes(data), mime
