"""Wise Old Man API-client (v2) met timeouts, retries en rate-limit bescherming."""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from urllib.parse import quote

import httpx

log = logging.getLogger(__name__)

BASIS_URL = "https://api.wiseoldman.net/v2"


class WomFout(RuntimeError):
    """Wise Old Man was niet bereikbaar of gaf een onverwacht antwoord."""


class WomOnbekend(WomFout):
    """WOM kent dit niet (404)."""


class WomPauze(WomFout):
    """De client houdt pauze na een rate limit of storing; er is geen verzoek verstuurd."""


def wom_melding(pauze_seconden: float) -> str:
    """Begrijpelijke staffmelding bij een WOM-storing (één tekst voor sync én events)."""
    minuten = max(1, round(pauze_seconden / 60))
    return (f"Wise Old Man reageert even niet. De bot pauzeert {minuten} min en probeert het daarna zelf "
            "opnieuw; events en ranks lopen gewoon door zodra WOM terug is. Blijft dit terugkomen? "
            "Zet een `WOM_API_KEY` in Railway.")


# Na een 429, of als WOM na alle pogingen niet reageert, stopt de client even helemaal met
# verzoeken. Elke volgende keer verdubbelt de pauze.
PAUZE_START = 5 * 60
PAUZE_MAX = 60 * 60


@dataclass(frozen=True)
class WomLid:
    player_id: int
    username: str
    display_name: str
    role: str | None
    lid_sinds: datetime | None
    bijgewerkt_op: datetime | None = None  # laatste keer dat WOM de hiscores ophaalde
    gewijzigd_op: datetime | None = None   # laatste keer dat er XP of kc bij kwam


@dataclass(frozen=True)
class WomStand:
    """Levels en XP van één speler, zoals WOM ze nu heeft."""
    levels: dict[str, int]
    xp: dict[str, int]
    gewijzigd_op: datetime | None


@dataclass(frozen=True)
class WomLevel:
    player_id: int
    display_name: str
    level: int
    experience: int


@dataclass(frozen=True)
class WomGain:
    player_id: int
    display_name: str
    gained: int


@dataclass(frozen=True)
class WomNaamwijziging:
    id: int
    player_id: int
    oude_naam: str
    nieuwe_naam: str
    op: datetime | None


def _parse_tijd(waarde: str | None) -> datetime | None:
    if not waarde:
        return None
    try:
        return datetime.fromisoformat(waarde.replace("Z", "+00:00"))
    except ValueError:
        return None


def _lees_stand(speler: Any) -> WomStand | None:
    skills = (((speler or {}).get("latestSnapshot") or {}).get("data") or {}).get("skills")
    if not skills:
        return None
    return WomStand(
        levels={naam: int(s.get("level") or 0) for naam, s in skills.items()},
        xp={naam: int(s.get("experience") or 0) for naam, s in skills.items()},
        gewijzigd_op=_parse_tijd(speler.get("lastChangedAt")),
    )


class WomClient:
    def __init__(
        self,
        api_key: str | None = None,
        user_agent: str = "vvv-discord-bot",
        timeout: float = 20.0,
        max_pogingen: int = 4,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        headers = {"User-Agent": user_agent}
        if api_key:
            headers["x-api-key"] = api_key
        # Zonder key: ~20 req/min, met key: ~100 req/min. Houd ruim afstand.
        self._min_interval = 0.7 if api_key else 3.2
        self._max_pogingen = max_pogingen
        self._laatste_verzoek = 0.0
        self._pauze_tot = 0.0
        self._pauze_duur = 0.0
        self._slot = asyncio.Lock()
        self._client = httpx.AsyncClient(
            base_url=BASIS_URL, headers=headers, timeout=timeout, transport=transport
        )

    async def sluit(self) -> None:
        await self._client.aclose()

    @property
    def pauze_resterend(self) -> float:
        """Seconden dat de client nog pauzeert na een rate limit (0 = geen pauze)."""
        return max(0.0, self._pauze_tot - time.monotonic())

    def _start_pauze(self, retry_after: int | None) -> None:
        self._pauze_duur = min(PAUZE_MAX, self._pauze_duur * 2 if self._pauze_duur else PAUZE_START)
        duur = max(self._pauze_duur, retry_after or 0)
        self._pauze_tot = time.monotonic() + duur
        log.warning("WOM onbereikbaar of limiet: %d minuten pauze voor alle verzoeken", round(duur / 60))

    async def _get(self, pad: str, params: dict[str, Any] | None = None) -> Any:
        for poging in range(1, self._max_pogingen + 1):
            if self.pauze_resterend:
                raise WomPauze(f"WOM-limiet bereikt, nog {max(1, round(self.pauze_resterend / 60))} min pauze")
            async with self._slot:
                wacht = self._min_interval - (time.monotonic() - self._laatste_verzoek)
                if wacht > 0:
                    await asyncio.sleep(wacht)
                self._laatste_verzoek = time.monotonic()
                try:
                    antwoord = await self._client.get(pad, params=params)
                except httpx.HTTPError as fout:
                    log.warning("WOM %s mislukt (poging %d): %s", pad, poging, type(fout).__name__)
                    antwoord = None

            if antwoord is not None:
                if antwoord.status_code == 200:
                    self._pauze_duur = 0.0
                    return antwoord.json()
                if antwoord.status_code == 404:
                    raise WomOnbekend(f"WOM {pad} gaf status 404")
                if antwoord.status_code not in (429, 500, 502, 503, 504):
                    raise WomFout(f"WOM {pad} gaf status {antwoord.status_code}")
                log.warning("WOM %s status %d (poging %d)", pad, antwoord.status_code, poging)
                retry_after = antwoord.headers.get("retry-after")
                if antwoord.status_code == 429:
                    # Wat WOM zelf zegt, zodat we de oorzaak in de logs kunnen terugzien.
                    log.warning("WOM 429: %s | retry-after=%s reset=%s", antwoord.text[:200], retry_after,
                                antwoord.headers.get("ratelimit-reset") or antwoord.headers.get("x-ratelimit-reset"))
                    # Doorproberen maakt een rate limit alleen erger: meteen pauze voor alle verzoeken.
                    self._start_pauze(int(retry_after) if retry_after and retry_after.isdigit() else None)
                    raise WomPauze(f"WOM-limiet bereikt (429) bij {pad}")
                if retry_after and retry_after.isdigit():
                    await asyncio.sleep(min(int(retry_after), 60))
                    continue
            await asyncio.sleep(min(2 ** poging, 30))
        # Na alle pogingen nog steeds niets: ook dan pauze, anders probeert elke taak het meteen weer.
        self._start_pauze(None)
        raise WomPauze(f"WOM {pad} niet bereikbaar na {self._max_pogingen} pogingen")

    async def snapshots(self, username: str, start: datetime,
                        eind: datetime) -> list[tuple[datetime, dict[str, int]]]:
        """De opgeslagen standen van één speler: (moment, levels per skill)."""
        rijen = await self._gepagineerd(
            f"/players/{quote(username, safe='')}/snapshots",
            {"startDate": start.isoformat(), "endDate": eind.isoformat()}, limit=50, max_aantal=1000)
        uit: list[tuple[datetime, dict[str, int]]] = []
        for r in rijen:
            moment = _parse_tijd(r.get("createdAt"))
            skills = (r.get("data") or {}).get("skills") or {}
            if moment:
                uit.append((moment, {naam: int(s.get("level") or 0) for naam, s in skills.items()}))
        return uit

    @property
    def met_sleutel(self) -> bool:
        return "x-api-key" in self._client.headers

    async def speler_stand(self, username: str) -> WomStand | None:
        """De huidige stand van één speler; net als bijwerken één poging."""
        return await self._speler("GET", username)

    async def werk_speler_bij(self, username: str) -> WomStand | None:
        """Laat WOM de hiscores van één speler opnieuw ophalen. None als dat voor deze speler niet lukt."""
        return await self._speler("POST", username)

    async def _speler(self, methode: str, username: str) -> WomStand | None:
        """Eén verzoek over één speler.

        Eén poging en geen algemene pauze bij een serverfout: een speler die niet op de hiscores te
        vinden is, mag syncs en events niet stilleggen. WOM geeft ook 429 (wachttijd tot 60 s) als
        deze speler net is bijgewerkt; alleen een langere of onbekende wachttijd pauzeert alles."""
        async with self._slot:
            if self.pauze_resterend:
                raise WomPauze(f"WOM-limiet bereikt, nog {max(1, round(self.pauze_resterend / 60))} min pauze")
            wacht = self._min_interval - (time.monotonic() - self._laatste_verzoek)
            if wacht > 0:
                await asyncio.sleep(wacht)
            self._laatste_verzoek = time.monotonic()
            try:
                antwoord = await self._client.request(methode, f"/players/{quote(username, safe='')}")
            except httpx.HTTPError as fout:
                log.warning("WOM-verzoek over een speler mislukt: %s", type(fout).__name__)
                return None
        if antwoord.status_code == 429:
            retry_after = antwoord.headers.get("retry-after")
            wachttijd = int(retry_after) if retry_after and retry_after.isdigit() else None
            if wachttijd is not None and wachttijd <= 60:
                return None
            self._start_pauze(wachttijd)
            raise WomPauze("WOM-limiet bereikt (429) bij bijwerken van een speler")
        if antwoord.status_code not in (200, 201):
            log.info("WOM-verzoek over een speler gaf status %d", antwoord.status_code)
            return None
        return _lees_stand(antwoord.json())

    async def _gepagineerd(self, pad: str, params: dict[str, Any], limit: int = 500,
                           max_aantal: int | None = None) -> list[dict]:
        """Haal pagina's op tot er niets meer komt. Een halve pagina is de laatste: dan geen extra verzoek.
        Met `max_aantal` stopt hij zodra er genoeg rijen zijn (WOM sorteert ranglijsten al)."""
        resultaten: list[dict] = []
        offset = 0
        if max_aantal is not None:
            limit = min(limit, max_aantal)
        while True:
            pagina = await self._get(pad, {**params, "limit": limit, "offset": offset})
            if not isinstance(pagina, list) or not pagina:
                break
            resultaten.extend(pagina)
            offset += len(pagina)
            if len(pagina) < limit or offset >= (max_aantal or 5000):  # 5000 = vangnet
                break
        return resultaten

    async def groepsleden(self, group_id: int) -> list[WomLid]:
        data = await self._get(f"/groups/{group_id}")
        leden: list[WomLid] = []
        for m in data.get("memberships", []):
            speler = m.get("player") or {}
            if "id" not in speler:
                continue
            leden.append(WomLid(
                player_id=int(speler["id"]),
                username=speler.get("username", ""),
                display_name=speler.get("displayName") or speler.get("username", ""),
                role=m.get("role"),
                lid_sinds=_parse_tijd(m.get("createdAt")),
                bijgewerkt_op=_parse_tijd(speler.get("updatedAt")),
                gewijzigd_op=_parse_tijd(speler.get("lastChangedAt")),
            ))
        return leden

    async def naam_van_speler(self, player_id: int) -> str | None:
        """De naam die nu bij dit speler-ID hoort. None = het ID bestaat niet meer (samengevoegd met een ander
        profiel), "" = gearchiveerd (iemand anders kreeg de naam, de nieuwe is onbekend)."""
        try:
            speler = await self._get(f"/players/id/{player_id}")
        except WomOnbekend:
            return None
        if speler.get("status") == "archived":
            return ""
        return speler.get("displayName") or speler.get("username") or ""

    async def groep_levels(self, group_id: int, skill: str) -> list[WomLevel]:
        rijen = await self._gepagineerd(f"/groups/{group_id}/hiscores", {"metric": skill})
        uit: list[WomLevel] = []
        for r in rijen:
            speler, data = r.get("player") or {}, r.get("data") or {}
            if "id" not in speler:
                continue
            uit.append(WomLevel(
                player_id=int(speler["id"]),
                display_name=speler.get("displayName") or speler.get("username", ""),
                level=int(data.get("level") or 0),
                experience=int(data.get("experience") or 0),
            ))
        return uit

    async def groep_gains(self, group_id: int, metric: str, start: datetime, eind: datetime,
                          max_aantal: int | None = None) -> list[WomGain]:
        """Gains van de groep voor één metric, hoogste eerst. Voor een event volstaat
        `max_aantal=50`: één verzoek, ruim genoeg voor de top 10 en de uitslag."""
        rijen = await self._gepagineerd(
            f"/groups/{group_id}/gained",
            {"metric": metric, "startDate": start.isoformat(), "endDate": eind.isoformat()},
            max_aantal=max_aantal,
        )
        uit: list[WomGain] = []
        for r in rijen:
            speler, data = r.get("player") or {}, r.get("data") or {}
            if "id" not in speler:
                continue
            uit.append(WomGain(
                player_id=int(speler["id"]),
                display_name=speler.get("displayName") or speler.get("username", ""),
                gained=int(data.get("gained") or 0),
            ))
        return uit

    async def groep_naamwijzigingen(self, group_id: int, max_aantal: int = 50) -> list[WomNaamwijziging]:
        """Goedgekeurde naamswijzigingen van groepsleden, nieuwste eerst (WOM geeft max. 50 per pagina)."""
        rijen = await self._gepagineerd(f"/groups/{group_id}/name-changes", {}, limit=50, max_aantal=max_aantal)
        uit: list[WomNaamwijziging] = []
        for r in rijen:
            if r.get("status") != "approved" or not r.get("oldName") or not r.get("newName"):
                continue
            if "id" not in r or "playerId" not in r:
                continue
            uit.append(WomNaamwijziging(
                id=int(r["id"]), player_id=int(r["playerId"]), oude_naam=str(r["oldName"]),
                nieuwe_naam=str(r["newName"]),
                op=_parse_tijd(r.get("resolvedAt")) or _parse_tijd(r.get("createdAt")),
            ))
        return uit
