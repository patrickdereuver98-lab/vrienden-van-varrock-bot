"""Orkestratie van de PvM-bingo: database + Gemini + engine + kaarttekening, zonder Discord-code."""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from src.services.bingo_engine import (
    AFGEKEURD,
    NIEUW,
    STANDAARD_DREMPEL,
    TWIJFEL,
    Beslissing,
    Team,
    Vakje,
    Voortgang,
    afgevinkt,
    beslis,
    bingo_prompt,
    dagstart,
    kies_team,
    lees_ai_antwoord,
    limiet_tekst,
    ranglijst,
    voortgang,
)
from src.services.bingo_kaart import KaartInfo, teken_kaart

log = logging.getLogger(__name__)

MAX_BESTAND = 8 * 1024 * 1024
TOEGESTANE_TYPES = {"image/png", "image/jpeg", "image/webp"}


def vakje_uit_rij(r: dict[str, Any]) -> Vakje:
    return Vakje(id=str(r["id"]), positie=int(r["positie"]), naam=r["naam"], aliassen=tuple(r.get("aliassen") or ()))


def team_uit_rij(r: dict[str, Any]) -> Team:
    return Team(id=str(r["id"]), naam=r["naam"], rol_id=r.get("rol_id") or None, leden=tuple(r.get("leden") or ()))


@dataclass
class BingoStaat:
    bingo: dict[str, Any]
    vakjes: list[Vakje]
    teams: list[Team]
    inzendingen: list[dict[str, Any]] = field(default_factory=list)

    @property
    def grootte(self) -> int:
        return int(self.bingo.get("grootte") or 5)

    def team(self, team_id: str) -> Team | None:
        return next((t for t in self.teams if t.id == team_id), None)

    def team_op_naam(self, naam: str) -> Team | None:
        naam = naam.strip().lower()
        return next((t for t in self.teams if t.naam.lower() == naam), None)

    def af_voor(self, team_id: str) -> dict[str, dict]:
        return afgevinkt(self.inzendingen, team_id)

    def voortgang(self, team_id: str) -> Voortgang:
        pos = {v.id: v.positie for v in self.vakjes}
        return voortgang(self.grootte, {pos[v] for v in self.af_voor(team_id) if v in pos})

    def ranglijst(self) -> list[tuple[Team, Voortgang]]:
        return ranglijst(self.grootte, self.teams, self.vakjes, self.inzendingen)


@dataclass(frozen=True)
class Uitkomst:
    """Resultaat van een ingezonden screenshot."""
    soort: str                     # goedgekeurd / twijfel / afgekeurd / dubbel / geen_team / limiet
    reden: str
    team: Team | None = None
    vakje: Vakje | None = None
    inzending_id: str | None = None


class BingoService:
    def __init__(self, repo: Any, gemini: Any, iconen: Any | None = None) -> None:
        self.repo = repo
        self.gemini = gemini
        self.iconen = iconen

    async def staat(self, bingo: dict[str, Any]) -> BingoStaat:
        vakjes, teams, inz = await self.repo.bingo_details(str(bingo["id"]))
        return BingoStaat(bingo, [vakje_uit_rij(v) for v in vakjes], [team_uit_rij(t) for t in teams], inz)

    async def actieve(self) -> BingoStaat | None:
        bingo = await self.repo.actieve_bingo()
        return await self.staat(bingo) if bingo else None

    async def verwerk(self, staat: BingoStaat, *, data: bytes, mime: str, discord_id: str, naam: str,
                      rol_ids: list[str], channel_id: str, message_id: str, max_per_dag: int = 0,
                      tijdzone: str = "Europe/Amsterdam") -> Uitkomst:
        """Screenshot verwerken: team bepalen, limiet checken, opslaan, laten lezen en beslissen."""
        team = kies_team(staat.teams, discord_id, rol_ids)
        if team is None:
            return Uitkomst("geen_team", "Je zit nog niet in een bingoteam. Vraag de staff om je toe te voegen.")
        bingo_id = str(staat.bingo["id"])
        if max_per_dag > 0:
            sinds = dagstart(datetime.now(timezone.utc), tijdzone).isoformat()
            vol = limiet_tekst(await self.repo.aantal_inzendingen(bingo_id, discord_id, sinds), max_per_dag)
            if vol:
                return Uitkomst("limiet", vol, team)
        rij = await self.repo.maak_inzending({
            "bingo_id": bingo_id, "team_id": team.id, "status": NIEUW, "discord_id": discord_id, "naam": naam[:80],
            "hash": hashlib.sha256(data).hexdigest(), "channel_id": channel_id, "message_id": message_id,
        })
        if rij is None:
            return Uitkomst("dubbel", "Deze screenshot is al eerder ingediend.", team)
        inzending_id = str(rij["id"])
        pad = f"{bingo_id}/{inzending_id}.{mime.split('/')[-1]}"
        opgeslagen = await self.repo.upload_screenshot(pad, data, mime)

        antwoord = await self.gemini.lees_afbeelding("bingo", data, mime, bingo_prompt(staat.vakjes))
        lezing = lees_ai_antwoord(antwoord)
        besluit: Beslissing = beslis(
            lezing, staat.vakjes, set(staat.af_voor(team.id)),
            drempel=float(staat.bingo.get("drempel") or STANDAARD_DREMPEL),
            automatisch=staat.bingo.get("automatisch") is not False,
        )
        velden: dict[str, Any] = {
            "status": besluit.status, "vakje_id": besluit.vakje_id, "reden": besluit.reden[:300],
            "bestand": pad if opgeslagen else None,
            "ai": None if lezing is None else {
                "vakje": lezing.vakje, "item": lezing.item, "zekerheid": lezing.zekerheid,
                "uitleg": lezing.uitleg, "geen_drop": lezing.geen_drop,
            },
        }
        if besluit.status != TWIJFEL:
            velden |= {"beoordeeld_door": "AI", "beoordeeld_op": datetime.now(timezone.utc).isoformat()}
        await self.repo.werk_inzending_bij(inzending_id, velden)
        if besluit.status != AFGEKEURD:
            staat.inzendingen.append({"id": inzending_id, "team_id": team.id, "vakje_id": besluit.vakje_id,
                                      "status": besluit.status, "naam": naam,
                                      "created_at": datetime.now(timezone.utc).isoformat()})
        vakje = next((v for v in staat.vakjes if v.id == besluit.vakje_id), None)
        log.info("Bingo-inzending %s: %s", inzending_id, besluit.status)
        return Uitkomst(besluit.status, besluit.reden, team, vakje, inzending_id)

    async def kaart(self, staat: BingoStaat, team: Team) -> bytes:
        pos = {v.id: v.positie for v in staat.vakjes}
        af = {pos[vid]: str(i.get("naam") or "") for vid, i in staat.af_voor(team.id).items() if vid in pos}
        iconen: dict[int, bytes] = {}
        if self.iconen is not None:
            try:
                iconen = await self.iconen.iconen({v.positie: v.naam for v in staat.vakjes})
            except Exception as fout:  # iconen zijn een extraatje
                log.info("Iconen niet geladen: %s", type(fout).__name__)
        info = KaartInfo(titel=str(staat.bingo.get("titel") or "PvM-bingo"), team=team.naam, grootte=staat.grootte,
                         vakjes=staat.vakjes, af=af, voortgang=staat.voortgang(team.id))
        return teken_kaart(info, iconen)
