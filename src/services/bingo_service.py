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
    Bijdrage,
    Team,
    TegelStand,
    Vakje,
    Voortgang,
    beslis,
    bijdragen,
    bingo_prompt,
    dagstart,
    eis_uit_json,
    kaart_lees_prompt,
    kies_team,
    lees_ai_antwoord,
    lees_kaart_antwoord,
    limiet_tekst,
    ranglijst,
    tegel_standen,
    voortgang,
)
from src.services.bingo_kaart import KaartInfo, teken_kaart
from src.services.osrs import normaliseer_rsn

log = logging.getLogger(__name__)

MAX_BESTAND = 8 * 1024 * 1024
TOEGESTANE_TYPES = {"image/png", "image/jpeg", "image/webp"}


def vakje_uit_rij(r: dict[str, Any]) -> Vakje:
    return Vakje(id=str(r["id"]), positie=int(r["positie"]), naam=r["naam"], aliassen=tuple(r.get("aliassen") or ()),
                 eis=eis_uit_json(r.get("eis")))


def team_uit_rij(r: dict[str, Any]) -> Team:
    return Team(id=str(r["id"]), naam=r["naam"], rol_id=r.get("rol_id") or None, leden=tuple(r.get("leden") or ()),
                kanalen={k: str(v) for k, v in (r.get("kanalen") or {}).items() if v})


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

    def bijdragen(self, team_id: str) -> dict[str, list[Bijdrage]]:
        return bijdragen(self.inzendingen, team_id)

    def standen(self, team_id: str) -> dict[str, TegelStand]:
        return tegel_standen(self.vakjes, self.inzendingen, team_id)

    def voortgang(self, team_id: str) -> Voortgang:
        standen = self.standen(team_id)
        return voortgang(self.grootte, {v.positie for v in self.vakjes if standen[v.id].af})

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
    item: str | None = None
    stand: TegelStand | None = None


class BingoService:
    def __init__(self, repo: Any, gemini: Any, iconen: Any | None = None) -> None:
        self.repo = repo
        self.gemini = gemini
        self.iconen = iconen
        self._achtergronden: dict[str, bytes | None] = {}

    async def staat(self, bingo: dict[str, Any]) -> BingoStaat:
        vakjes, teams, inz = await self.repo.bingo_details(str(bingo["id"]))
        return BingoStaat(bingo, [vakje_uit_rij(v) for v in vakjes], [team_uit_rij(t) for t in teams], inz)

    async def actieve(self) -> BingoStaat | None:
        bingo = await self.repo.actieve_bingo()
        return await self.staat(bingo) if bingo else None

    async def teams(self, bingo_id: str) -> list[Team]:
        return [team_uit_rij(t) for t in await self.repo.bingo_teams(bingo_id)]

    async def verwerk(self, staat: BingoStaat, *, data: bytes, mime: str, discord_id: str, naam: str,
                      rol_ids: list[str], channel_id: str, message_id: str, max_per_dag: int = 0,
                      tijdzone: str = "Europe/Amsterdam", team: Team | None = None) -> Uitkomst:
        """Screenshot verwerken: team bepalen, limiet checken, opslaan, laten lezen en beslissen.

        `team`: al bekend, omdat de screenshot in het inleverkanaal van dat team staat."""
        team = team or kies_team(staat.teams, discord_id, rol_ids)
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
        try:
            return await self._beoordeel(staat, team, inzending_id, pad, data, mime, naam, discord_id)
        except Exception:
            # De rij staat er al, dus opnieuw posten telt als dubbel. Staff kijkt ernaar.
            log.exception("Bingo-inzending %s verwerken mislukt", inzending_id)
            reden = "Verwerken lukte niet; staff kijkt ernaar."
            await self.repo.werk_inzending_bij(inzending_id, {"status": TWIJFEL, "reden": reden})
            return Uitkomst(TWIJFEL, reden, team, inzending_id=inzending_id)

    async def _beoordeel(self, staat: BingoStaat, team: Team, inzending_id: str, pad: str, data: bytes, mime: str,
                         naam: str, discord_id: str) -> Uitkomst:
        opgeslagen = await self.repo.upload_screenshot(pad, data, mime)
        if opgeslagen:  # meteen vastleggen: gaat het lezen mis, dan ziet staff de screenshot wel
            await self.repo.werk_inzending_bij(inzending_id, {"bestand": pad})

        antwoord = await self.gemini.lees_afbeelding("bingo", data, mime, bingo_prompt(staat.vakjes))
        lezing = lees_ai_antwoord(antwoord)
        lid = await self.repo.lid_op_discord(discord_id)
        gestart = staat.bingo.get("gestart_op")
        besluit: Beslissing = beslis(
            lezing, staat.vakjes, staat.bijdragen(team.id),
            drempel=float(staat.bingo.get("drempel") or STANDAARD_DREMPEL),
            automatisch=staat.bingo.get("automatisch") is not False,
            lid_rsns=frozenset(normaliseer_rsn(a["rsn"]) for a in (lid or {}).get("member_accounts") or []
                               if a.get("rsn")),
            gestart_op=datetime.fromisoformat(gestart) if gestart else None,
        )
        velden: dict[str, Any] = {
            "status": besluit.status, "vakje_id": besluit.vakje_id, "reden": besluit.reden[:300],
            "item": besluit.item, "aantal": besluit.aantal,
            "ai": None if lezing is None else {
                "vakje": lezing.vakje, "item": lezing.item, "zekerheid": lezing.zekerheid,
                "uitleg": lezing.uitleg, "geen_drop": lezing.geen_drop, "aantal": lezing.aantal,
                "rsn": lezing.rsn, "datum": lezing.datum,
            },
        }
        if besluit.status != TWIJFEL:
            velden |= {"beoordeeld_door": "AI", "beoordeeld_op": datetime.now(timezone.utc).isoformat()}
        await self.repo.werk_inzending_bij(inzending_id, velden)
        if besluit.status != AFGEKEURD:
            staat.inzendingen.append({"id": inzending_id, "team_id": team.id, "vakje_id": besluit.vakje_id,
                                      "status": besluit.status, "naam": naam,
                                      "item": besluit.item, "aantal": besluit.aantal,
                                      "created_at": datetime.now(timezone.utc).isoformat()})
        vakje = next((v for v in staat.vakjes if v.id == besluit.vakje_id), None)
        log.info("Bingo-inzending %s: %s", inzending_id, besluit.status)
        stand = staat.standen(team.id).get(vakje.id) if vakje else None
        return Uitkomst(besluit.status, besluit.reden, team, vakje, inzending_id, besluit.item, stand)

    async def _achtergrond(self, pad: str | None) -> bytes | None:
        if not pad:
            return None
        if pad not in self._achtergronden:
            self._achtergronden[pad] = await self.repo.download_bestand(pad)
        return self._achtergronden[pad]

    async def kaart(self, staat: BingoStaat, team: Team) -> bytes:
        standen = staat.standen(team.id)
        per_positie = {v.positie: standen[v.id] for v in staat.vakjes}
        achtergrond = await self._achtergrond(staat.bingo.get("achtergrond"))
        iconen: dict[int, bytes] = {}
        if self.iconen is not None and achtergrond is None:
            try:
                namen = {v.positie: v.vereist.items[0].naam for v in staat.vakjes}
                bestanden: dict[str, str] = {}
                if hasattr(self.repo, "item_iconen"):
                    bestanden = await self.repo.item_iconen(list(namen.values()))
                iconen = await self.iconen.iconen(namen, bestanden)
            except Exception as fout:  # iconen zijn een extraatje
                log.info("Iconen niet geladen: %s", type(fout).__name__)
        info = KaartInfo(titel=str(staat.bingo.get("titel") or "PvM-bingo"), team=team.naam, grootte=staat.grootte,
                         vakjes=staat.vakjes, standen=per_positie, voortgang=staat.voortgang(team.id),
                         kop=bool(staat.bingo.get("achtergrond_kop")))
        return teken_kaart(info, iconen, achtergrond)

    async def lees_kaart(self, bingo: dict[str, Any]) -> tuple[list[str], int]:
        """Laat Gemini de tegels van het geüploade kaartplaatje voorstellen.

        Geeft (regels in dashboard-schrijfwijze, aantal twijfelgevallen). Het voorstel wordt
        alleen opgeslagen; de staff neemt het over of past het aan.
        """
        pad = bingo.get("achtergrond")
        data = await self._achtergrond(pad)
        if not data:
            raise RuntimeError("deze bingo heeft nog geen kaartplaatje")
        mime = "image/png" if data.startswith(b"\x89PNG") else "image/webp" if data[8:12] == b"WEBP" else "image/jpeg"
        grootte = int(bingo.get("grootte") or 5)
        antwoord = await self.gemini.lees_afbeelding(
            "bingo_kaart", data, mime, kaart_lees_prompt(grootte, bool(bingo.get("achtergrond_kop"))), max_tokens=3000)
        regels, twijfel = lees_kaart_antwoord(antwoord, grootte)
        if not regels:
            raise RuntimeError("de AI kon de kaart niet lezen (geen key of geen antwoord)")
        await self.repo.zet_bingo_voorstel(str(bingo["id"]), "\n".join(regels))
        return regels, twijfel
