"""Orkestratie van WOM-sync, 99/Max-detectie en rank-checks.

Combineert repository + WOM-client + pure engines. Bevat geen Discord-code:
de uitkomst is een lijst gestructureerde resultaten die de cogs posten.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import Any, Protocol

from src.services.osrs import SKILLS, normaliseer_rsn, wom_rol_naar_rank
from src.services.progression_engine import Mijlpaal, detecteer_mijlpalen, skills_dicht_bij_99
from src.services.rank_engine import (
    KomendeRankup,
    LidRankInvoer,
    RankActie,
    RankBesluit,
    beoordeel_lid,
    komende_rankups,
)
from src.services.wom_client import WomClient, WomFout, WomNaamwijziging

log = logging.getLogger(__name__)


class RepoProtocol(Protocol):  # minimale interface, handig voor tests met een nep-repo
    async def alle_leden(self) -> list[dict[str, Any]]: ...


# Verdwijnt in één sync meer dan dit deel van de leden uit de WOM-groep, dan is
# er waarschijnlijk iets mis met WOM (of de groep-ID). Dan markeren we niemand
# als vertrokken en laat de bot het aan staff zien.
MAX_VERTREK_FRACTIE = 0.25


@dataclass
class LedenSyncResultaat:
    wom_leden: int = 0
    gekoppeld_aan_bestaand: int = 0
    nieuw_aangemaakt: list[str] = field(default_factory=list)
    niet_meer_in_wom: list[str] = field(default_factory=list)
    teruggekeerd: list[str] = field(default_factory=list)
    vertrek_overgeslagen: bool = False  # te veel vermisten: niet als vertrokken gemarkeerd
    naamwijzigingen: list[tuple[str, str]] = field(default_factory=list)  # (oud, nieuw)


# Eerste keer: de geschiedenis van de WOM-groep ophalen (max. 10 pagina's); daarna alleen de nieuwste.
NAAMWIJZIGINGEN_EERSTE_KEER = 500
NAAMWIJZIGINGEN_PER_SYNC = 50
NAAMGESCHIEDENIS_VLAG = "naamgeschiedenis_geladen"  # bot_settings: eerste ophaalronde gedaan


def naam_sleutel(member_id: str, oud: str, nieuw: str) -> str:
    """Zelfde wijziging = zelfde sleutel, of hij nu uit de sync of uit de WOM-lijst komt.
    Per lid (niet per account), zodat een opnieuw aangemaakt account geen dubbele regel geeft."""
    return f"{member_id}:{normaliseer_rsn(oud)}>{normaliseer_rsn(nieuw)}"


def naamwijziging_rij(acc: dict[str, Any], oud: str, nieuw: str, bron: str,
                      op: datetime | None = None, wom_id: int | None = None) -> dict[str, Any]:
    # Altijd alle kolommen: in één batch moeten de rijen dezelfde sleutels hebben.
    return {
        "member_id": acc["member_id"], "account_id": acc["id"], "oude_rsn": oud, "nieuwe_rsn": nieuw,
        "bron": bron, "sleutel": naam_sleutel(acc["member_id"], oud, nieuw),
        "gewijzigd_op": (op or datetime.now(timezone.utc)).isoformat(), "wom_id": wom_id,
    }


def wom_naamwijzigingen_rijen(wijzigingen: Iterable[WomNaamwijziging],
                              per_wom_id: dict[int, dict[str, Any]]) -> list[dict[str, Any]]:
    """Alleen wijzigingen van spelers die we kennen; zelfde naam (alleen hoofdletters) telt niet."""
    rijen = []
    for w in wijzigingen:
        acc = per_wom_id.get(w.player_id)
        if acc is None or normaliseer_rsn(w.oude_naam) == normaliseer_rsn(w.nieuwe_naam):
            continue
        rijen.append(naamwijziging_rij(acc, w.oude_naam, w.nieuwe_naam, "wom", w.op, w.id))
    return rijen


def mag_vertrek_markeren(aantal_leden: int, aantal_vermist: int, wom_leden: int) -> bool:
    """Alleen als WOM echt leden teruggaf en het om een klein deel van de clan gaat."""
    if wom_leden == 0 or aantal_vermist == 0:
        return False
    return aantal_vermist <= max(1, int(aantal_leden * MAX_VERTREK_FRACTIE))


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
    lid_per_id = {lid["id"]: lid for lid in leden}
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
            per_wom_id[w.player_id] = acc
            wijzig: dict[str, Any] = {}
            if acc.get("wom_player_id") != w.player_id:
                wijzig["wom_player_id"] = w.player_id
                resultaat.gekoppeld_aan_bestaand += 1
            nieuwe_norm = normaliseer_rsn(w.display_name)
            if nieuwe_norm != acc["rsn_normalized"] and nieuwe_norm not in per_rsn:
                # Naamswijziging in OSRS: WOM volgt het speler-ID, wij volgen mee en bewaren de oude naam.
                wijzig.update({"rsn": w.display_name, "rsn_normalized": nieuwe_norm})
                resultaat.naamwijzigingen.append((acc["rsn"], w.display_name))
                await _bewaar_namen(repo, [naamwijziging_rij(acc, acc["rsn"], w.display_name, "sync")])
            if wijzig:
                await repo.werk_account_bij(acc["id"], wijzig)
            eigenaar = lid_per_id.get(acc["member_id"])
            if eigenaar and eigenaar.get("status") == "verlaten":
                # Weer in de clan: terug naar actief (of koppeling nodig zonder Discord).
                await repo.werk_lid_bij(eigenaar["id"], {
                    "status": "actief" if eigenaar.get("discord_id") else "koppeling_nodig"})
                resultaat.teruggekeerd.append(w.display_name)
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
        per_wom_id[w.player_id] = acc
        gezien.add(acc["id"])
        resultaat.nieuw_aangemaakt.append(w.display_name)

    # Een lid is vertrokken als geen van zijn accounts nog in de WOM-groep zit.
    vermist = [
        lid for lid in leden
        if lid.get("status") != "verlaten" and lid.get("member_accounts")
        and not any(a["id"] in gezien for a in lid["member_accounts"])
    ]
    actief = sum(1 for lid in leden if lid.get("status") != "verlaten")
    resultaat.niet_meer_in_wom = [(_primair_account(lid) or {}).get("rsn", "?") for lid in vermist]
    if mag_vertrek_markeren(actief, len(vermist), resultaat.wom_leden):
        for lid in vermist:
            await repo.werk_lid_bij(lid["id"], {"status": "verlaten"})
    elif vermist:
        resultaat.vertrek_overgeslagen = True

    await _haal_naamwijzigingen(repo, wom, group_id, per_wom_id)
    return resultaat


async def _haal_naamwijzigingen(repo: Any, wom: WomClient, group_id: int,
                                per_wom_id: dict[int, dict[str, Any]]) -> None:
    """Naamgeschiedenis uit WOM aanvullen. Mislukt dit, dan gaat de sync gewoon door."""
    try:
        eerste_keer = not await repo.instelling(NAAMGESCHIEDENIS_VLAG)
        wijzigingen = await wom.groep_naamwijzigingen(
            group_id, NAAMWIJZIGINGEN_EERSTE_KEER if eerste_keer else NAAMWIJZIGINGEN_PER_SYNC)
        rijen = wom_naamwijzigingen_rijen(wijzigingen, per_wom_id)
        if rijen:
            await repo.sla_naamwijzigingen_op(rijen)
        if eerste_keer:
            await repo.zet_instelling(NAAMGESCHIEDENIS_VLAG, True)
    except WomFout as fout:
        log.warning("Naamswijzigingen ophalen mislukt: %s", fout)
    except Exception:
        log.exception("Naamswijzigingen opslaan mislukt")


async def _bewaar_namen(repo: Any, rijen: list[dict[str, Any]]) -> None:
    """Naamgeschiedenis is een bijzaak: een fout mag de ledensync niet breken."""
    try:
        await repo.sla_naamwijzigingen_op(rijen)
    except Exception:
        log.exception("Naamswijziging opslaan mislukt")


async def sync_levels(repo: Any, wom: WomClient, group_id: int,
                      skills: Iterable[str] | None = None) -> LevelSyncResultaat:
    """Haal levels op bij WOM en zoek nieuwe 99's en max.

    Zonder `skills` gaat het om alle skills (de dagelijkse sync, die ook de baseline
    van nieuwe accounts vastlegt). Met `skills` is het een snelle check van alleen die
    skills; accounts zonder baseline slaan we dan over, die pakt de dagelijkse sync op.
    """
    volledig = skills is None
    te_halen = list(SKILLS if skills is None else skills)
    resultaat = LevelSyncResultaat()
    if not te_halen:
        return resultaat
    leden = await repo.alle_leden()
    acc_per_wom: dict[int, tuple[dict[str, Any], dict[str, Any]]] = {}
    for lid in leden:
        if lid.get("status") == "verlaten":
            continue
        for acc in lid.get("member_accounts") or []:
            if acc.get("wom_player_id") and (volledig or acc.get("baseline_done")):
                acc_per_wom[int(acc["wom_player_id"])] = (acc, lid)

    nieuw: dict[str, dict[str, int]] = {}
    xp: dict[str, dict[str, int]] = {}
    for skill in te_halen:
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

    for acc, lid in acc_per_wom.values():
        levels = nieuw.get(acc["id"])
        if not levels:
            continue
        oud = vorig.get(acc["id"], {})
        # Bij een snelle check alleen de opgehaalde skills bijwerken; de rest (nodig voor max) blijft.
        totaal = levels if volledig else {**oud, **levels}
        uitkomst = detecteer_mijlpalen(acc["id"], oud, totaal, bool(acc.get("baseline_done")), al_gelogd)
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


async def check_99s(repo: Any, wom: WomClient, group_id: int,
                    marge: int = 500_000) -> tuple[list[str], LevelSyncResultaat]:
    """Snelle 99/max-check: alleen skills waarin iemand bijna 99 is (een paar WOM-calls)."""
    actieve_accounts = {acc["id"] for lid in await repo.alle_leden() if lid.get("status") != "verlaten"
                        for acc in lid.get("member_accounts") or []}
    xp = {a: per_skill for a, per_skill in (await repo.skill_ervaring()).items() if a in actieve_accounts}
    skills = skills_dicht_bij_99(xp, marge)
    return skills, await sync_levels(repo, wom, group_id, skills)


def _namen(lijst: list[str], max_aantal: int = 20) -> str:
    meer = len(lijst) - max_aantal
    return ", ".join(lijst[:max_aantal]) + (f" en nog {meer}" if meer > 0 else "")


def sync_samenvatting(leden: LedenSyncResultaat, levels: LevelSyncResultaat) -> tuple[str, bool]:
    """Korte samenvatting van een WOM-sync en of er iets nieuws in staat.

    Alleen bij nieuws (nieuwe leden, vertrek, terugkeer, nieuwe 99/max) hoort de
    melding in het logkanaal; anders volstaat één regel in het dashboard-logboek.
    """
    regels: list[str] = []
    if leden.nieuw_aangemaakt:
        regels.append(f"Nieuw in de clan (nog koppelen): {_namen(leden.nieuw_aangemaakt)}")
    if leden.niet_meer_in_wom:
        status = ("niet als vertrokken gemarkeerd, te veel tegelijk; controleer WOM"
                  if leden.vertrek_overgeslagen else "gemarkeerd als vertrokken")
        regels.append(f"Niet meer in de WOM-groep ({status}): {_namen(leden.niet_meer_in_wom)}")
    if leden.teruggekeerd:
        regels.append(f"Weer terug in de clan: {_namen(leden.teruggekeerd)}")
    if leden.naamwijzigingen:
        regels.append("Nieuwe naam: " + _namen([f"{oud} → {nieuw}" for oud, nieuw in leden.naamwijzigingen]))
    if levels.nieuwe_mijlpalen:
        regels.append(f"Nieuwe 99/max: {_namen([nm.rsn for nm in levels.nieuwe_mijlpalen])}")
    kop = f"WOM-sync: {leden.wom_leden} leden"
    if not regels:
        return f"{kop}, niets nieuws.", False
    return kop + "\n" + "\n".join(regels), True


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


async def komende_rankups_lijst(repo: Any, vandaag: date, binnen_dagen: int | None = None,
                                rank: str | None = None) -> list[KomendeRankup]:
    """Komende rank-ups van alle actieve leden (voor /rankups en het vaste overzicht)."""
    tiers = await repo.rank_tiers()
    leden: list[tuple[str, LidRankInvoer]] = []
    for lid in await repo.alle_leden():
        joined = lid.get("joined_clan_at")
        acc = _primair_account(lid)
        leden.append(((acc or {}).get("rsn") or "?", LidRankInvoer(
            member_id=lid["id"], current_rank=lid.get("current_rank"),
            joined_clan_at=date.fromisoformat(joined[:10]) if joined else None,
            status=lid.get("status", "actief"), manual_override=bool(lid.get("manual_override")),
        )))
    return komende_rankups(leden, tiers, vandaag, binnen_dagen, rank)
