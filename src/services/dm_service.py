"""Verzamelt uit de database welke DM's er klaarstaan. Rekenwerk zit in dm_engine."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from src.services.dm_engine import WINST_TELT, Dm, DmLid, RankWijziging, Winst, rank_dms, stil_sleutel, winst_dms
from src.services.rank_engine import dagen_in_clan

# Begin van de DM's (bot_settings): alles van daarvoor krijgt nooit alsnog een DM.
DM_VANAF = "dm_vanaf"
# Verder terug kijkt de bot niet: een DM van een week oud is vreemd.
VENSTER = timedelta(days=3)


def _tijd(waarde: Any) -> datetime:
    return datetime.fromisoformat(str(waarde).replace("Z", "+00:00"))


def _lid(member_id: str, rij: dict[str, Any]) -> DmLid:
    accounts = sorted(rij.get("member_accounts") or [], key=lambda a: not a.get("is_primary"))
    rsn = accounts[0]["rsn"] if accounts else rij.get("discord_name") or "clanmaat"
    return DmLid(member_id, rij.get("discord_id"), rsn, rij.get("current_rank"), rij.get("status") or "actief")


def _dagen(rij: dict[str, Any], op: datetime) -> int | None:
    joined = rij.get("joined_clan_at")
    return dagen_in_clan(date.fromisoformat(str(joined)[:10]) if joined else None, op.date())


async def vanaf(repo: Any, aan: bool, test_mode: bool, nu: datetime) -> datetime | None:
    """Vanaf wanneer DM's gelden; None = nu niets sturen.

    De eerste ronde, en de eerste na opnieuw aanzetten of na een wissel van de testmodus, legt
    alleen het begin vast. Zo krijgt niemand een DM over iets van daarvoor (les 1) of over een
    event of rank waarmee in de testmodus is geoefend.
    """
    opgeslagen = await repo.instelling(DM_VANAF)
    if not aan:
        if opgeslagen:
            await repo.zet_instelling(DM_VANAF, {})
        return None
    if not opgeslagen or opgeslagen.get("test") != test_mode:
        await repo.zet_instelling(DM_VANAF, {"op": nu.isoformat(), "test": test_mode})
        return None
    return max(_tijd(opgeslagen["op"]), nu - VENSTER)


async def openstaande_dms(repo: Any, sinds: datetime, nu: datetime, test_mode: bool) -> list[Dm]:
    """Alle DM's sinds `sinds` die nog niet verstuurd (of bewust overgeslagen) zijn."""
    wijzigingen: list[RankWijziging] = []
    for r in await repo.gemelde_rankups(sinds):
        p = r.get("payload") or {}
        # Een rank-up uit de testmodus is niet echt doorgevoerd.
        if r.get("members") and p.get("naar") and not str(r["dedupe_key"]).startswith("test:"):
            wijzigingen.append(RankWijziging(r["id"], _lid(r["member_id"], r["members"]), p.get("van"), p["naar"],
                                             _tijd(r["created_at"]), dagen=p.get("dagen")))
    door_staff = [RankWijziging(r["id"], _lid(r["member_id"], r["members"]), r.get("from_rank"), r["to_rank"],
                                _tijd(r["changed_at"]), door_staff=True,
                                dagen=_dagen(r["members"], _tijd(r["changed_at"])))
                  for r in await repo.staff_rankwijzigingen(sinds) if r.get("members")]
    if door_staff:
        stil = await repo.bestaande_sleutels([stil_sleutel(w.id) for w in door_staff])
        wijzigingen += [w for w in door_staff if stil_sleutel(w.id) not in stil]

    winsten = await _winsten(repo, nu - WINST_TELT)
    dms = winst_dms(w for w in winsten if w.op > sinds)
    if wijzigingen:
        dms += rank_dms(wijzigingen, winsten, await repo.rank_tiers(), nu)
    if not dms:
        return []
    al = await repo.bestaande_sleutels([claim_sleutel(d, test_mode) for d in dms])
    return [d for d in dms if claim_sleutel(d, test_mode) not in al]


def claim_sleutel(dm: Dm, test_mode: bool) -> str:
    """In testmodus een eigen sleutel, zodat de echte DM later alsnog kan (les 5)."""
    return f"test:{dm.sleutel}" if test_mode else dm.sleutel


async def _winsten(repo: Any, sinds: datetime) -> list[Winst]:
    rijen = [r for r in await repo.winnaars_sinds(sinds) if r["positie"] == 1 or r.get("prijs")]
    if not rijen:
        return []
    leden = await repo.leden_op_rsns(sorted({r["rsn_normalized"] for r in rijen}))
    return [Winst(r["event_id"], r["events"]["type"], r["events"]["title"],
                  _lid(leden[r["rsn_normalized"]]["id"], leden[r["rsn_normalized"]]), r["rsn"], r["positie"],
                  int(r["gained"]), r.get("prijs"), _tijd(r["created_at"]),
                  r["events"].get("metric") or "")
            for r in rijen if r["rsn_normalized"] in leden]
