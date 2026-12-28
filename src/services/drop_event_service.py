"""Drop-events: inzendingen verwerken en de stand/uitslag samenstellen. Zonder Discord-code.

De cog `drop_events` geeft de screenshot door; deze service slaat hem op (privé-bucket `bingo`,
map `events/`), laat Gemini kijken, laat de engine beslissen en schrijft het resultaat weg.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
from typing import Any

from src.services.drop_event_engine import (
    AFGEKEURD,
    GOEDGEKEURD,
    TWIJFEL,
    Context,
    Controle,
    DropBesluit,
    DropRegels,
    EerderItem,
    Inlevering,
    SpelerStand,
    beslis,
    drop_prompt,
    lees_drop_antwoord,
    lezing_json,
    regels_uit_json,
    stand,
)
from src.services.icoon_herkenning import IcoonLezing, lees_iconen
from src.services.icoon_herkenning import lezing_json as iconen_json
from src.services.osrs import normaliseer_rsn

log = logging.getLogger(__name__)

NIEUW = "nieuw"
OPEN = (NIEUW, TWIJFEL)


def _tijd(waarde: Any) -> datetime | None:
    if not waarde:
        return None
    try:
        return datetime.fromisoformat(str(waarde).replace("Z", "+00:00"))
    except ValueError:
        return None


def items_uit(waarde: Any) -> tuple[tuple[str, int], ...]:
    """[{"naam": .., "aantal": ..}] uit de database → ((naam, aantal), ...)."""
    if not isinstance(waarde, list):
        return ()
    uit = []
    for r in waarde:
        if isinstance(r, dict) and r.get("naam"):
            try:
                aantal = max(1, min(100, int(r.get("aantal") or 1)))
            except (TypeError, ValueError):
                aantal = 1
            uit.append((str(r["naam"]), aantal))
    return tuple(uit)


def items_json(items: tuple[tuple[str, int], ...]) -> list[dict[str, Any]]:
    return [{"naam": n, "aantal": a} for n, a in items]


def speler_sleutel(rij: dict[str, Any]) -> str:
    """Lid-ID (alts tellen samen), anders het Discord-account."""
    if rij.get("member_id"):
        return str(rij["member_id"])
    return f"discord:{rij.get('discord_id') or rij.get('rsn') or rij.get('id')}"


def inleveringen(rijen: list[dict[str, Any]], namen: dict[str, str]) -> list[Inlevering]:
    """Goedgekeurde inzendingen als invoer voor de telling. `namen`: member_id → primaire RSN."""
    uit = []
    for r in rijen:
        if r.get("status") != GOEDGEKEURD:
            continue
        items = items_uit(r.get("items"))
        if not items:
            continue
        naam = namen.get(str(r.get("member_id") or "")) or r.get("rsn") or r.get("naam") or "Onbekend"
        moment = _tijd(r.get("screenshot_tijd")) or _tijd(r.get("created_at")) or datetime.now(timezone.utc)
        uit.append(Inlevering(speler_sleutel(r), str(naam), items, moment))
    return uit


@dataclass(frozen=True)
class Uitkomst:
    soort: str                  # goedgekeurd / twijfel / afgekeurd / dubbel
    reden: str
    besluit: DropBesluit | None = None
    inzending_id: str | None = None
    ai_op: bool = False         # het AI-budget van vandaag is op: elke volgende screenshot gaat zo naar staff


class DropEventService:
    def __init__(self, repo: Any, gemini: Any, iconen: Any | None = None) -> None:
        self.repo = repo
        self.gemini = gemini
        self.iconen = iconen    # WikiIconen; None = geen icoon-check
        self._icoon_cache: dict[tuple[str, tuple[str, ...]], dict[str, bytes]] = {}  # (event, items) → naam → png

    async def _wiki_iconen(self, event_id: str, items: tuple[str, ...]) -> dict[str, bytes]:
        """Iconen van de items van een event, één keer per event opgehaald (wiki, via de itemcache)."""
        sleutel = (event_id, items)
        if sleutel in self._icoon_cache:
            return self._icoon_cache[sleutel]
        bestanden = await self.repo.item_iconen(list(items)) if hasattr(self.repo, "item_iconen") else {}
        per_plek = await self.iconen.iconen(dict(enumerate(items)), bestanden)
        gevonden = {items[i]: data for i, data in per_plek.items()}
        if len(gevonden) < len(items):
            log.info("Icoon-check: %d van %d iconen gevonden", len(gevonden), len(items))
        if len(gevonden) == len(items):  # onvolledig (wiki hapert) = volgende keer opnieuw proberen
            self._icoon_cache[sleutel] = gevonden
        return gevonden

    async def _icoon_lezing(self, event_id: str, regels: DropRegels, data: bytes) -> IcoonLezing | None:
        """Wat de icoon-check in de kist ziet. Nooit een reden om een inzending te laten mislukken."""
        if self.iconen is None or regels.icoon_modus == "uit" or not regels.items:
            return None
        try:
            iconen = await self._wiki_iconen(event_id, regels.items)
            if not iconen:
                return None
            return await asyncio.to_thread(lees_iconen, data, iconen)
        except Exception as fout:
            log.warning("Icoon-check mislukt: %s", type(fout).__name__)
            return None

    async def verwerk(self, event: dict[str, Any], *, data: bytes, mime: str, discord_id: str | None, naam: str,
                      channel_id: str, message_id: str, geplaatst_op: datetime,
                      tijdzone: str = "Europe/Amsterdam", dink_rsn: str = "") -> Uitkomst:
        """`dink_rsn`: de speler volgens een Dink-bericht. Dat is geen bewijs, dus dan beslist staff altijd."""
        regels = regels_uit_json(event.get("regels"))
        event_id = str(event["id"])
        if dink_rsn:
            account = await self.repo.account_op_rsn(normaliseer_rsn(dink_rsn))
            lid = ({**(account.get("members") or {}), "member_accounts": [{"rsn": account["rsn"]}]}
                   if account else None)
            discord_id = (lid or {}).get("discord_id")
        else:
            lid = await self.repo.lid_op_discord(str(discord_id))
        member_id = str(lid["id"]) if lid else None
        rij = await self.repo.maak_drop_inzending({
            "event_id": event_id, "status": NIEUW, "discord_id": discord_id, "member_id": member_id,
            "naam": naam[:80], "hash": hashlib.sha256(data).hexdigest(),
            "channel_id": channel_id, "message_id": message_id,
        })
        if rij is None:
            return Uitkomst("dubbel", "Deze screenshot is al eerder ingeleverd.")
        inzending_id = str(rij["id"])
        try:
            pad = f"events/{event_id}/{inzending_id}.{mime.split('/')[-1]}"
            opgeslagen = await self.repo.upload_screenshot(pad, data, mime)
            antwoord = await self.gemini.lees_afbeelding("drop_event", data, mime, drop_prompt(regels.items),
                                                         max_tokens=600, event_type="DROP")
            lezing = lees_drop_antwoord(antwoord)
            iconen = await self._icoon_lezing(event_id, regels, data)
            ctx = Context(
                start=_tijd(event["starts_at"]), eind=_tijd(event["ends_at"]), geplaatst_op=geplaatst_op,
                wachtwoord=str(event.get("wachtwoord") or ""),
                lid_rsns=frozenset(normaliseer_rsn(a["rsn"]) for a in (lid or {}).get("member_accounts") or []
                                   if a.get("rsn")),
                eerder=await self._eerder(event_id, inzending_id, discord_id, member_id),
                event_tijdzone=tijdzone,
            )
            besluit = beslis(lezing, regels, ctx, iconen)
            budget = getattr(self.gemini, "budget", None)
            ai_op = antwoord is None and budget is not None and budget.dag_op(datetime.now(timezone.utc))
            if ai_op:
                besluit = replace(besluit, reden="De AI heeft zijn maximum voor vandaag gehad; staff kijkt dit na.")
            if besluit.status != AFGEKEURD and await self.repo.hash_bij_ander_event(rij["hash"], event_id):
                c = Controle("hergebruik", TWIJFEL, "Deze screenshot is al bij een eerder event ingeleverd.")
                besluit = replace(besluit, status=TWIJFEL, controles=(*besluit.controles, c), reden=c.tekst)
            if dink_rsn:
                reden = f"Via Dink voor {dink_rsn}. {besluit.reden}".strip()
                c = Controle("dink", TWIJFEL, "Binnengekomen via Dink; staff beslist.")
                besluit = replace(besluit, status=TWIJFEL, rsn=besluit.rsn or dink_rsn, reden=reden,
                                  controles=(*besluit.controles, c))
            velden: dict[str, Any] = {
                "status": besluit.status, "reden": besluit.reden[:300], "rsn": (besluit.rsn or None),
                "items": items_json(besluit.items),
                "screenshot_tijd": besluit.screenshot_tijd.isoformat() if besluit.screenshot_tijd else None,
                "bestand": pad if opgeslagen else None,
                "ai": ({**lezing_json(lezing), **({"iconen": iconen_json(iconen)} if iconen else {})}
                       if lezing else None),
                "controles": [{"naam": c.naam, "uitkomst": c.uitkomst, "tekst": c.tekst} for c in besluit.controles],
            }
            if besluit.status != TWIJFEL:
                velden |= {"beoordeeld_door": "AI", "beoordeeld_op": datetime.now(timezone.utc).isoformat()}
            await self.repo.werk_drop_inzending_bij(inzending_id, velden)
        except Exception:
            # Nooit een inzending laten hangen op 'nieuw': dan zou de uitslag blijven wachten.
            await self.repo.werk_drop_inzending_bij(inzending_id, {
                "status": TWIJFEL, "reden": "Verwerken mislukt; staff kijkt ernaar."})
            raise
        log.info("Drop-inzending %s: %s", inzending_id, besluit.status)
        return Uitkomst(besluit.status, besluit.reden, besluit, inzending_id, ai_op)

    async def _eerder(self, event_id: str, zelf: str, discord_id: str | None, member_id: str | None
                      ) -> tuple[EerderItem, ...]:
        uit: list[EerderItem] = []
        for r in await self.repo.drop_inzendingen(event_id):
            if r["id"] == zelf or r.get("status") not in (GOEDGEKEURD, TWIJFEL):
                continue
            if not ((member_id and r.get("member_id") == member_id)
                    or (discord_id and r.get("discord_id") == discord_id)):
                continue
            moment = _tijd(r.get("screenshot_tijd"))
            uit += [EerderItem(n, moment) for n, _ in items_uit(r.get("items"))]
        return tuple(uit)

    async def stand(self, event: dict[str, Any], rijen: list[dict[str, Any]] | None = None
                    ) -> tuple[list[SpelerStand], list[Inlevering], list[dict[str, Any]]]:
        """(stand, inleveringen, alle inzendingen) van een event."""
        rijen = rijen if rijen is not None else await self.repo.drop_inzendingen(str(event["id"]))
        namen = await self.repo.primaire_rsns([str(r["member_id"]) for r in rijen
                                                if r.get("member_id") and r.get("status") == GOEDGEKEURD])
        inl = inleveringen(rijen, namen)
        waarden = {str(k).lower(): int(v) for k, v in (event.get("item_waarden") or {}).items()
                   if isinstance(v, int | float)}
        return stand(inl, waarden), inl, rijen

    async def ruim_hangende_op(self, rijen: list[dict[str, Any]], nu: datetime) -> int:
        """Inzendingen die na 10 minuten nog 'nieuw' zijn (bot herstart tijdens verwerken) → twijfel."""
        aantal = 0
        for r in rijen:
            gemaakt = _tijd(r.get("created_at"))
            if r.get("status") == NIEUW and gemaakt and nu - gemaakt > timedelta(minutes=10):
                await self.repo.werk_drop_inzending_bij(str(r["id"]), {
                    "status": TWIJFEL, "reden": "Verwerken is niet afgerond; staff kijkt ernaar."})
                r["status"] = TWIJFEL
                aantal += 1
        return aantal


def regels_van(event: dict[str, Any]) -> DropRegels:
    return regels_uit_json(event.get("regels"))


__all__ = ["AFGEKEURD", "DropEventService", "OPEN", "Uitkomst", "inleveringen", "items_uit", "regels_van",
           "speler_sleutel"]
