"""Orkestratie van WOM-sync, 99/Max-detectie en rank-checks.

Combineert repository + WOM-client + pure engines. Bevat geen Discord-code:
de uitkomst is een lijst gestructureerde resultaten die de cogs posten.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import Any, Protocol

from src.services.osrs import SKILLS, normaliseer_rsn, wom_rol_naar_rank
from src.services.progression_engine import Mijlpaal, detecteer_mijlpalen
from src.services.rank_engine import LidRankInvoer, RankActie, RankBesluit, beoordeel_lid
from src.services.wom_client import WomClient

log = logging.getLogger(__name__)


class RepoProtocol(Protocol):  # minimale interface, handig voor tests met een nep-repo
    async def alle_leden(self) -> list[dict[str, Any]]: ...


@dataclass
class LedenSyncResultaat:
    wom_leden: int = 0
    gekoppeld_aan_bestaand: int = 0
    nieuw_aangemaakt: list[str] = field(default_factory=list)
    niet_meer_in_wom: list[str] = field(default_factory=list)


@dataclass
class NieuweMijlpaal:
    mijlpaal: Mijlpaal
    rsn: str
    member_id: str
    discord_id: str | None


@dataclass
class LevelSyncResultaat:
    accounts_bijgewerkt: int = 0
    baseline_vastgelegd: int = 0
    nieuwe_mijlpalen: list[NieuweMijlpaal] = field(default_factory=list)


@dataclass
class RankKandidaat:
    besluit: RankBesluit
    member: dict[str, Any]
    rsn: str | None


def _primair_account(lid: dict[str, Any]) -> dict[str, Any] | None:
    accounts = lid.get("member_accounts") or []
    for a in accounts:
        if a.get("is_primary"):
            return a
    return accounts[0] if accounts else None


async def sync_leden(repo: Any, wom: WomClient, group_id: int, bekende_ranks: set[str]) -> LedenSyncResultaat:
    resultaat = LedenSyncResultaat()
    wom_leden = await wom.groepsleden(group_id)
    resultaat.wom_leden = len(wom_leden)

    leden = await repo.alle_leden()
    per_rsn: dict[str, dict[str, Any]] = {}
    per_wom_id: dict[int, dict[str, Any]] = {}
    for lid in leden:
        for acc in lid.get("member_accounts") or []:
            per_rsn[acc["rsn_normalized"]] = acc
            if acc.get("wom_player_id"):
                per_wom_id[int(acc["wom_player_id"])] = acc

    gezien: set[str] = set()
    for w in wom_leden:
        acc = per_wom_id.get(w.player_id) or per_rsn.get(normaliseer_rsn(w.display_name)) \
            or per_rsn.get(normaliseer_rsn(w.username))
        if acc:
            gezien.add(acc["id"])
            wijzig: dict[str, Any] = {}
            if acc.get("wom_player_id") != w.player_id:
                wijzig["wom_player_id"] = w.player_id
                resultaat.gekoppeld_aan_bestaand += 1
            nieuwe_norm = normaliseer_rsn(w.display_name)
            if nieuwe_norm != acc["rsn_normalized"] and nieuwe_norm not in per_rsn:
                # Naamswijziging in OSRS: WOM volgt het speler-ID, wij volgen mee.
                wijzig.update({"rsn": w.display_name, "rsn_normalized": nieuwe_norm})
            if wijzig:
                await repo.werk_account_bij(acc["id"], wijzig)
            continue

        rank = wom_rol_naar_rank(w.role, bekende_ranks) or "Protector"
        lid = await repo.maak_lid({
            "status": "koppeling_nodig",
            "current_rank": rank,
            "joined_clan_at": (w.lid_sinds or datetime.now(timezone.utc)).date().isoformat(),
            "source": "wom",
        })
        acc = await repo.maak_account({
            "member_id": lid["id"], "rsn": w.display_name,
            "rsn_normalized": normaliseer_rsn(w.display_name),
            "wom_player_id": w.player_id, "is_primary": True,
        })
        per_rsn[acc["rsn_normalized"]] = acc
        gezien.add(acc["id"])
        resultaat.nieuw_aangemaakt.append(w.display_name)

    for lid in leden:
        if lid.get("status") == "verlaten":
            continue
        acc = _primair_account(lid)
        if acc and acc["id"] not in gezien:
            resultaat.niet_meer_in_wom.append(acc["rsn"])

    return resultaat


async def sync_levels(repo: Any, wom: WomClient, group_id: int) -> LevelSyncResultaat:
    resultaat = LevelSyncResultaat()
    leden = await repo.alle_leden()
    acc_per_wom: dict[int, tuple[dict[str, Any], dict[str, Any]]] = {}
    for lid in leden:
        if lid.get("status") == "verlaten":
            continue
        for acc in lid.get("member_accounts") or []:
            if acc.get("wom_player_id"):
                acc_per_wom[int(acc["wom_player_id"])] = (acc, lid)

    nieuw: dict[str, dict[str, int]] = {}
    xp: dict[str, dict[str, int]] = {}
    for skill in SKILLS:
        for regel in await wom.groep_levels(group_id, skill):
            gevonden = acc_per_wom.get(regel.player_id)
            if not gevonden:
                continue
            acc_id = gevonden[0]["id"]
            nieuw.setdefault(acc_id, {})[skill] = regel.level
            xp.setdefault(acc_id, {})[skill] = regel.experience

    vorig = await repo.skill_levels()
    al_gelogd = await repo.gelogde_sleutels("99:") | await repo.gelogde_sleutels("max:")
    nu = datetime.now(timezone.utc).isoformat()
    op_te_slaan: list[dict[str, Any]] = []

    for wom_id, (acc, lid) in acc_per_wom.items():
        levels = nieuw.get(acc["id"])
        if not levels:
            continue
        uitkomst = detecteer_mijlpalen(acc["id"], vorig.get(acc["id"], {}), levels,
                                       bool(acc.get("baseline_done")), al_gelogd)
        for m in uitkomst.baseline_mijlpalen:
            await repo.claim_melding(m.soort, m.dedupe_sleutel, member_id=lid["id"],
                                     payload={"skill": m.skill, "baseline": True}, posted=False)
            resultaat.baseline_vastgelegd += 1
        for m in uitkomst.nieuwe_mijlpalen:
            resultaat.nieuwe_mijlpalen.append(NieuweMijlpaal(m, acc["rsn"], lid["id"], lid.get("discord_id")))
        if not acc.get("baseline_done"):
            await repo.werk_account_bij(acc["id"], {"baseline_done": True})
        for skill, level in levels.items():
            op_te_slaan.append({"account_id": acc["id"], "skill": skill, "level": level,
                                "experience": xp[acc["id"]].get(skill, 0), "updated_at": nu})
        resultaat.accounts_bijgewerkt += 1

    await repo.sla_levels_op(op_te_slaan)
    return resultaat


async def rank_kandidaten(repo: Any, vandaag: date) -> tuple[list[RankKandidaat], list[RankKandidaat]]:
    """Geeft (promoties, vlag_opheffen) terug."""
    tiers = await repo.rank_tiers()
    promoties: list[RankKandidaat] = []
    vlaggen: list[RankKandidaat] = []
    for lid in await repo.alle_leden():
        joined = lid.get("joined_clan_at")
        invoer = LidRankInvoer(
            member_id=lid["id"],
            current_rank=lid.get("current_rank"),
            joined_clan_at=date.fromisoformat(joined[:10]) if joined else None,
            status=lid.get("status", "actief"),
            manual_override=bool(lid.get("manual_override")),
            skip_auto_rank_until_eligible=bool(lid.get("skip_auto_rank_until_eligible")),
        )
        besluit = beoordeel_lid(invoer, tiers, vandaag)
        acc = _primair_account(lid)
        kandidaat = RankKandidaat(besluit, lid, acc["rsn"] if acc else None)
        if besluit.actie == RankActie.PROMOVEREN:
            promoties.append(kandidaat)
        elif besluit.actie == RankActie.VLAG_OPHEFFEN:
            vlaggen.append(kandidaat)
    return promoties, vlaggen
