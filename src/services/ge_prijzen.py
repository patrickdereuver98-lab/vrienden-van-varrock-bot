"""GE-prijzen van de OSRS Wiki (prices.runescape.wiki), voor de waarde in drop-events.

Eén keer per event: de mapping (naam → item-ID) en de laatste prijzen. Een prijs is het gemiddelde
van de laatste koop- en verkoopprijs, of de ene die er is. Lukt het niet, dan een leeg resultaat:
de stand toont dan een sterretje en staff beslist bij een gelijkspel.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable, Mapping

import httpx

log = logging.getLogger(__name__)

BASIS = "https://prices.runescape.wiki/api/v1/osrs"


def waarden_uit(mapping: Iterable[Mapping], latest: Mapping[str, Mapping], namen: Iterable[str]) -> dict[str, int]:
    """Puur: itemnaam (kleine letters) → prijs in gp, alleen voor `namen` die gevonden worden."""
    gezocht = {n.strip().lower() for n in namen if n and n.strip()}
    ids: dict[str, str] = {}
    for item in mapping:
        naam = str(item.get("name") or "").strip().lower()
        if naam in gezocht and item.get("id") is not None:
            ids[naam] = str(item["id"])
    uit: dict[str, int] = {}
    for naam, item_id in ids.items():
        p = latest.get(item_id) or {}
        prijzen = [int(v) for v in (p.get("high"), p.get("low")) if isinstance(v, int | float) and v > 0]
        if prijzen:
            uit[naam] = round(sum(prijzen) / len(prijzen))
    return uit


async def haal_waarden(namen: Iterable[str], user_agent: str, timeout: float = 20.0) -> dict[str, int]:
    """Haal de prijzen op. Bij een fout: {} (nooit een exception)."""
    namen = list(namen)
    if not namen:
        return {}
    try:
        async with httpx.AsyncClient(timeout=timeout, headers={"User-Agent": user_agent}) as client:
            mapping = (await client.get(f"{BASIS}/mapping")).raise_for_status().json()
            latest = (await client.get(f"{BASIS}/latest")).raise_for_status().json().get("data", {})
    except (httpx.HTTPError, ValueError) as fout:
        log.warning("GE-prijzen niet opgehaald: %s", type(fout).__name__)
        return {}
    waarden = waarden_uit(mapping if isinstance(mapping, list) else [], latest, namen)
    log.info("GE-prijzen: %d van %d items gevonden", len(waarden), len(namen))
    return waarden
