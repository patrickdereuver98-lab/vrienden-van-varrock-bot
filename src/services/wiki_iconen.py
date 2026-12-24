"""Itemiconen van de OSRS Wiki voor de bingokaart, met een cache in het geheugen.

Lukt het ophalen niet (item heet anders, wiki onbereikbaar), dan tekent de kaart alleen
de naam. Een icoon is dus een extraatje, nooit een vereiste.
"""

from __future__ import annotations

import asyncio
import logging
from urllib.parse import quote

import httpx

log = logging.getLogger(__name__)

BASIS = "https://oldschool.runescape.wiki/images/"
API = "https://oldschool.runescape.wiki/api.php"
PET_PAGINA = "Pets/Collection log"


async def haal_petpagina(user_agent: str, timeout: float = 10.0) -> str | None:
    """HTML van de wiki-pagina met alle pets (MediaWiki-API), of None als het niet lukt."""
    params = {"action": "parse", "page": PET_PAGINA, "prop": "text", "redirects": "1",
              "format": "json", "formatversion": "2"}
    try:
        async with httpx.AsyncClient(timeout=timeout, headers={"User-Agent": user_agent}) as client:
            res = await client.get(API, params=params)
            res.raise_for_status()
            return str(res.json()["parse"]["text"])
    except (httpx.HTTPError, KeyError, TypeError, ValueError) as fout:
        log.info("Petlijst van de wiki niet opgehaald (%s)", type(fout).__name__)
        return None


def wiki_bestandsnaam(item: str) -> str:
    """'twisted bow' → 'Twisted_bow.png' (wiki-conventie: eerste letter hoofdletter)."""
    naam = "_".join(item.strip().split())
    return f"{naam[:1].upper()}{naam[1:]}.png" if naam else ""


class WikiIconen:
    def __init__(self, user_agent: str = "vvv-discord-bot", timeout: float = 6.0) -> None:
        self._ua = user_agent
        self._timeout = timeout
        self._cache: dict[str, bytes | None] = {}

    async def _haal(self, client: httpx.AsyncClient, item: str, bestand: str | None = None) -> bytes | None:
        sleutel = item.strip().lower()
        if sleutel in self._cache:
            return self._cache[sleutel]
        bestand = (bestand or wiki_bestandsnaam(item)).replace(" ", "_")
        data: bytes | None = None
        if bestand:
            try:
                res = await client.get(BASIS + quote(bestand))
                if res.status_code == 200 and res.headers.get("content-type", "").startswith("image/"):
                    data = res.content[:500_000]
                elif res.status_code != 404:
                    return None  # 429/5xx: niet cachen, later opnieuw proberen
            except httpx.HTTPError as fout:
                log.info("Wiki-icoon %s niet opgehaald (%s)", bestand, type(fout).__name__)
                return None  # niet cachen: volgende keer opnieuw proberen
        self._cache[sleutel] = data
        return data

    async def iconen(self, items: dict[int, str], bestanden: dict[str, str] | None = None) -> dict[int, bytes]:
        """{positie: itemnaam} → {positie: png} voor de iconen die gevonden zijn.

        `bestanden` (itemnaam in kleine letters → bestandsnaam) komt uit de itemcache van het
        dashboard; ontbreekt een naam daar, dan geldt de wiki-conventie.
        """
        bestanden = bestanden or {}
        async with httpx.AsyncClient(timeout=self._timeout, follow_redirects=True,
                                     headers={"User-Agent": self._ua}) as client:
            resultaten = await asyncio.gather(
                *(self._haal(client, naam, bestanden.get(naam.strip().lower())) for naam in items.values()))
        return {pos: data for pos, data in zip(items, resultaten, strict=True) if data}
