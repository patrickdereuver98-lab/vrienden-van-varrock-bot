"""Orkestratie van WOM-sync, 99/Max-detectie en rank-checks.

Combineert repository + WOM-client + pure engines. Bevat geen Discord-code:
de uitkomst is een lijst gestructureerde resultaten die de cogs posten.
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any, Protocol

from src.services.osrs import SKILLS, normaliseer_rsn, wom_rol_naar_rank
from src.services.progression_engine import Mijlpaal, detecteer_mijlpalen, liep_achter, skills_op_99
from src.services.rank_engine import (
    KomendeRankup,
    LidRankInvoer,
    RankActie,
    RankBesluit,
    RankTier,
    beoordeel_lid,
    komende_rankups,
    neem_wom_rank_over,
    rank_up_dedupe_sleutel,
    rankup_gegeven,
    verlaagd_in_wom,
)
from src.services.wom_client import WomClient, WomFout, WomNaamwijziging, WomStand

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
    naam_kwijt: list[str] = field(default_factory=list)  # iemand anders heeft de naam nu; de nieuwe is onbekend
    # Voor het dashboard: wie er bij kwam en wie wegging ({"id", "rsn"}, bij terugkeer ook "terug").
    erbij: list[dict[str, Any]] = field(default_factory=list)
    weg: list[dict[str, Any]] = field(default_factory=list)
    # Rank in WOM per bekend lid (hoofdaccount): (lid, account, rank).
    wom_ranks: list[tuple[dict[str, Any], dict[str, Any], str]] = field(default_factory=list)


@dataclass
class WomRankWijziging:
    member_id: str
    discord_id: str | None
    rsn: str
    van: str | None
    naar: str


@dataclass
class WomRankResultaat:
    overgenomen: list[WomRankWijziging] = field(default_factory=list)
    afgevinkt: list[int] = field(default_factory=list)  # meldingen (rank-ups) die in-game gegeven zijn
    afgevinkt_namen: list[str] = field(default_factory=list)
    mislukt: int = 0


WOM_AFGEVINKT_DOOR = "WOM"
# Zo lang krijgt in-game de tijd om bij te trekken nadat een rank in de bot is aangepast of afgevinkt.
WOM_BIJTREKKEN = timedelta(hours=24)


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


async def _is_ander(repo: Any, wom: WomClient, acc: dict[str, Any], groep: dict[int, str],
                    per_rsn: dict[str, dict[str, Any]], resultaat: LedenSyncResultaat) -> bool:
    """Een onbekende speler heeft de naam van een bekend account. Is het echt iemand anders?

    Bestaat het oude speler-ID nog onder een andere naam, dan wel: het oude account krijgt zijn eigen naam en de
    nieuweling erft geen rank, diensttijd of Discord. Is dat ID weg, dan voegde WOM twee profielen samen."""
    oud_id = int(acc["wom_player_id"])
    naam = groep[oud_id] if oud_id in groep else await wom.naam_van_speler(oud_id)
    if naam is None or normaliseer_rsn(naam) == acc["rsn_normalized"]:
        return False
    oude_rsn = acc["rsn"]
    if naam and normaliseer_rsn(naam) not in per_rsn:
        nieuw = naam
        resultaat.naamwijzigingen.append((oude_rsn, naam))
        await _bewaar_namen(repo, [naamwijziging_rij(acc, oude_rsn, naam, "sync")])
    else:  # nieuwe naam onbekend: vrijmaken; komt diegene terug, dan volgt de echte naam op speler-ID
        nieuw = f"{oude_rsn} (oud {oud_id})"
        resultaat.naam_kwijt.append(nieuw)
    await _hernoem(repo, acc, {"rsn": nieuw, "rsn_normalized": normaliseer_rsn(nieuw)}, per_rsn)
    return True


async def _hernoem(repo: Any, acc: dict[str, Any], wijzig: dict[str, Any],
                   per_rsn: dict[str, dict[str, Any]]) -> None:
    await repo.werk_account_bij(acc["id"], wijzig)
    if "rsn_normalized" in wijzig:
        # De oude naam is vrij: wie hem deze ronde heeft, is iemand anders.
        if per_rsn.get(acc["rsn_normalized"]) is acc:
            del per_rsn[acc["rsn_normalized"]]
        per_rsn[wijzig["rsn_normalized"]] = acc
    acc.update(wijzig)


async def sync_leden(repo: Any, wom: WomClient, group_id: int, bekende_ranks: set[str],
                     naamgeschiedenis: bool = True,
                     voor_vertrek: Callable[[list[str]], Awaitable[None]] | None = None) -> LedenSyncResultaat:
    """Leden gelijktrekken met de WOM-groep. Zonder `naamgeschiedenis` kost dit één WOM-verzoek."""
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
    groep = {w.player_id: w.display_name for w in wom_leden}
    for w in wom_leden:
        acc = per_wom_id.get(w.player_id)
        if acc is None:
            acc = per_rsn.get(normaliseer_rsn(w.display_name)) or per_rsn.get(normaliseer_rsn(w.username))
            if acc and acc.get("wom_player_id") and int(acc["wom_player_id"]) != w.player_id:
                try:
                    if await _is_ander(repo, wom, acc, groep, per_rsn, resultaat):
                        acc = None
                except WomFout as fout:
                    log.warning("Kan niet nagaan van wie een naam is: %s", fout)
                    gezien.add(acc["id"])  # niets wijzigen, de volgende ronde kijkt opnieuw
                    continue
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
                await _hernoem(repo, acc, wijzig, per_rsn)
            eigenaar = lid_per_id.get(acc["member_id"])
            wom_rank = wom_rol_naar_rank(w.role, bekende_ranks)
            if eigenaar and wom_rank and acc.get("is_primary"):
                resultaat.wom_ranks.append((eigenaar, acc, wom_rank))
            if eigenaar and eigenaar.get("status") == "verlaten":
                # Weer in de clan: terug naar actief (of koppeling nodig zonder Discord).
                await repo.werk_lid_bij(eigenaar["id"], {
                    "status": "actief" if eigenaar.get("discord_id") else "koppeling_nodig"})
                resultaat.teruggekeerd.append(w.display_name)
                resultaat.erbij.append({"id": eigenaar["id"], "rsn": w.display_name, "terug": True})
                # Een tweede account van hetzelfde lid mag niet nog een keer als terugkeer tellen.
                eigenaar["status"] = "actief"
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
            "wom_rank": wom_rol_naar_rank(w.role, bekende_ranks),
        })
        per_rsn[acc["rsn_normalized"]] = acc
        per_wom_id[w.player_id] = acc
        gezien.add(acc["id"])
        resultaat.nieuw_aangemaakt.append(w.display_name)
        resultaat.erbij.append({"id": lid["id"], "rsn": w.display_name})

    # Een lid is vertrokken als geen van zijn accounts nog in de WOM-groep zit.
    vermist = [
        lid for lid in leden
        if lid.get("status") != "verlaten" and lid.get("member_accounts")
        and not any(a["id"] in gezien for a in lid["member_accounts"])
    ]
    actief = sum(1 for lid in leden if lid.get("status") != "verlaten")
    resultaat.niet_meer_in_wom = [(_primair_account(lid) or {}).get("rsn", "?") for lid in vermist]
    if mag_vertrek_markeren(actief, len(vermist), resultaat.wom_leden):
        # Eerst noteren wie weggaat: valt de bot hierna om, dan komen ze niet nog eens als vertrokken langs.
        if vermist and voor_vertrek is not None:
            await voor_vertrek([lid["id"] for lid in vermist])
        for lid in vermist:
            await repo.werk_lid_bij(lid["id"], {"status": "verlaten"})
            resultaat.weg.append({"id": lid["id"], "rsn": (_primair_account(lid) or {}).get("rsn", "?")})
    elif vermist:
        resultaat.vertrek_overgeslagen = True

    if naamgeschiedenis:
        await _haal_naamwijzigingen(repo, wom, group_id, per_wom_id)
    return resultaat


async def verwerk_wom_ranks(repo: Any, leden: LedenSyncResultaat, tiers: list[RankTier],
                            vandaag: date) -> WomRankResultaat:
    """Rankwijzigingen uit WOM overnemen en rank-ups afvinken die in-game al gegeven zijn.
    Een fout bij één lid houdt de rest niet tegen; dat lid komt de volgende ronde opnieuw aan bod."""
    resultaat = WomRankResultaat()
    open_rankups: dict[str, list[dict[str, Any]]] = {}
    for m in await repo.open_rankups():
        open_rankups.setdefault(m["member_id"], []).append(m)

    for lid, acc, wom_rank in leden.wom_ranks:
        try:
            await _verwerk_wom_rank(repo, lid, acc, wom_rank, open_rankups.get(lid["id"], []), tiers, vandaag,
                                    resultaat)
        except Exception:
            log.exception("Rank uit WOM verwerken mislukt voor lid %s", lid["id"])
            resultaat.mislukt += 1
    return resultaat


async def _verwerk_wom_rank(repo: Any, lid: dict[str, Any], acc: dict[str, Any], wom_rank: str,
                            open_rankups: list[dict[str, Any]], tiers: list[RankTier], vandaag: date,
                            resultaat: WomRankResultaat) -> None:
    vorige = acc.get("wom_rank")
    if lid.get("current_rank") != wom_rank and not lid.get("manual_override"):
        # Opnieuw lezen: staff kan de rank tijdens de sync hebben aangepast of vastgezet.
        lid = {**lid, **(await repo.lid(lid["id"]) or {})}
        huidige = lid.get("current_rank")
        wachten = (any((m.get("payload") or {}).get("naar") == huidige for m in open_rankups)
                   or await repo.rank_net_aangepast(lid["id"], datetime.now(timezone.utc) - WOM_BIJTREKKEN))
        if neem_wom_rank_over(huidige, wom_rank, vorige, bool(lid.get("manual_override")), wachten, tiers):
            if verlaagd_in_wom(wom_rank, vorige, tiers):
                # In-game verlaagd door staff: de diensttijd mag dat niet meteen weer terugdraaien.
                besluit = beoordeel_lid(_rank_invoer(lid | {"current_rank": wom_rank}), tiers, vandaag)
                if besluit.actie == RankActie.PROMOVEREN:
                    await repo.claim_melding("rank_up", rank_up_dedupe_sleutel(lid["id"], besluit.naar_rank or ""),
                                             member_id=lid["id"], posted=False,
                                             payload={"van": wom_rank, "naar": besluit.naar_rank, "verlaagd": True})
            await repo.log_rank_wijziging(lid["id"], huidige, wom_rank, "wom")
            await repo.werk_lid_bij(lid["id"], {"current_rank": wom_rank, "skip_auto_rank_until_eligible": False})
            resultaat.overgenomen.append(
                WomRankWijziging(lid["id"], lid.get("discord_id"), acc["rsn"], huidige, wom_rank))
    for m in open_rankups:
        if rankup_gegeven((m.get("payload") or {}).get("naar"), wom_rank, tiers):
            await repo.vink_melding_af(m["id"], WOM_AFGEVINKT_DOOR)
            resultaat.afgevinkt.append(m["id"])
            resultaat.afgevinkt_namen.append(f"{acc['rsn']} ({m['payload']['naar']})")
    # Als laatste: gaat er hierboven iets mis, dan ziet de volgende ronde de wijziging opnieuw.
    if vorige != wom_rank:
        await repo.werk_account_bij(acc["id"], {"wom_rank": wom_rank})


def leden_details(leden: LedenSyncResultaat, ranks: WomRankResultaat) -> dict[str, Any]:
    """Wat `sync_runs.details` over de leden bewaart; het dashboard toont hieruit wie erbij en weg is."""
    return {
        "wom_leden": leden.wom_leden, "nieuw": len(leden.nieuw_aangemaakt),
        "niet_meer_in_wom": len(leden.niet_meer_in_wom), "vertrokken": len(leden.weg),
        "teruggekeerd": len(leden.teruggekeerd), "erbij": leden.erbij, "weg": leden.weg,
        "ranks_uit_wom": len(ranks.overgenomen), "rankups_afgevinkt": len(ranks.afgevinkt),
    }


def is_ledennieuws(leden: LedenSyncResultaat, ranks: WomRankResultaat) -> bool:
    return bool(leden.erbij or leden.weg or leden.naamwijzigingen or ranks.overgenomen or ranks.afgevinkt)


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


# Zo ver terug kijken we in WOM om te zien hoe lang een profiel achterliep.
SNAPSHOT_VENSTER = timedelta(days=30)


async def _oude_mijlpalen(wom: WomClient, rsn: str, mijlpalen: list[Mijlpaal]) -> list[Mijlpaal]:
    """Welke van deze nieuwe mijlpalen kwamen pas binnen nadat het profiel lang had achtergelopen?
    Lukt het navragen niet, dan melden we ze gewoon: een echte 99 missen is erger."""
    if not mijlpalen:
        return []
    nu = datetime.now(timezone.utc)
    try:
        snapshots = await wom.snapshots(rsn, nu - SNAPSHOT_VENSTER, nu)
    except WomFout as fout:
        log.warning("Achterstand van een profiel niet te controleren: %s", fout)
        return []
    return [m for m in mijlpalen if liep_achter(snapshots, m.skill)]


LegVast = Callable[[list[NieuweMijlpaal]], Awaitable[list[NieuweMijlpaal]]]


async def sync_levels(repo: Any, wom: WomClient, group_id: int,
                      leg_vast: LegVast | None = None) -> LevelSyncResultaat:
    """Haal de levels van alle skills op bij WOM en zoek nieuwe 99's en max.

    `leg_vast` claimt de nieuwe mijlpalen en geeft terug wat er nog gepost moet worden. Dat gebeurt vóór het
    opslaan van de levels: valt de bot ertussen stil, dan ziet de volgende ronde de 99 anders niet meer."""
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
    op_te_slaan: list[dict[str, Any]] = []
    for acc, lid in acc_per_wom.values():
        levels = nieuw.get(acc["id"])
        if levels:
            op_te_slaan += await _verwerk_account(repo, wom, acc, lid, levels, xp[acc["id"]],
                                                  vorig.get(acc["id"], {}), al_gelogd, resultaat)

    if leg_vast is not None and resultaat.nieuwe_mijlpalen:
        resultaat.nieuwe_mijlpalen = await leg_vast(resultaat.nieuwe_mijlpalen)
    await repo.sla_levels_op(op_te_slaan)
    return resultaat


async def verwerk_standen(repo: Any, wom: WomClient, standen: dict[int, WomStand],
                          leg_vast: LegVast | None = None) -> LevelSyncResultaat:
    """Nieuwe 99's van net bijgewerkte spelers, zonder op de 99-check te wachten. `leg_vast`: zie `sync_levels`."""
    resultaat = LevelSyncResultaat()
    if not standen:
        return resultaat
    accounts = [a for a in await repo.accounts_op_wom_ids(list(standen))
                if (a.get("members") or {}).get("status") != "verlaten"]
    vorig = await repo.skill_levels([a["id"] for a in accounts])
    op_te_slaan: list[dict[str, Any]] = []
    for acc in accounts:
        stand = standen[int(acc["wom_player_id"])]
        levels = {s: stand.levels[s] for s in SKILLS if s in stand.levels}
        oud = vorig.get(acc["id"], {})
        al_gelogd: set[str] = set()
        # Alleen bij een mogelijke mijlpaal hoeven we de meldingen op te zoeken.
        if not acc.get("baseline_done") or skills_op_99(levels) - skills_op_99({s: v[0] for s, v in oud.items()}):
            al_gelogd = (await repo.gelogde_sleutels(f"99:{acc['id']}:")
                         | await repo.gelogde_sleutels(f"max:{acc['id']}"))
        op_te_slaan += await _verwerk_account(repo, wom, acc, acc["members"], levels, stand.xp, oud,
                                              al_gelogd, resultaat)
    if leg_vast is not None and resultaat.nieuwe_mijlpalen:
        resultaat.nieuwe_mijlpalen = await leg_vast(resultaat.nieuwe_mijlpalen)
    await repo.sla_levels_op(op_te_slaan)
    return resultaat


async def _verwerk_account(repo: Any, wom: WomClient, acc: dict[str, Any], lid: dict[str, Any],
                           levels: dict[str, int], xp: dict[str, int], oud: dict[str, tuple[int, int]],
                           al_gelogd: set[str], resultaat: LevelSyncResultaat) -> list[dict[str, Any]]:
    """Zoek mijlpalen bij één account; geeft alleen de gewijzigde skills terug om op te slaan."""
    uitkomst = detecteer_mijlpalen(acc["id"], {s: v[0] for s, v in oud.items()}, levels,
                                   bool(acc.get("baseline_done")), al_gelogd)
    for m in uitkomst.baseline_mijlpalen:
        await repo.claim_melding(m.soort, m.dedupe_sleutel, member_id=lid["id"],
                                 payload={"skill": m.skill, "baseline": True}, posted=False)
        resultaat.baseline_vastgelegd += 1
    oude = await _oude_mijlpalen(wom, acc["rsn"], uitkomst.nieuwe_mijlpalen)
    for m in uitkomst.nieuwe_mijlpalen:
        if m in oude:  # wel vastleggen, anders komt hij later alsnog
            await repo.claim_melding(m.soort, m.dedupe_sleutel, member_id=lid["id"],
                                     payload={"skill": m.skill, "rsn": acc["rsn"], "te_oud": True},
                                     posted=False)
            continue
        resultaat.nieuwe_mijlpalen.append(NieuweMijlpaal(m, acc["rsn"], lid["id"], lid.get("discord_id")))
    if not acc.get("baseline_done"):
        await repo.werk_account_bij(acc["id"], {"baseline_done": True})
    resultaat.accounts_bijgewerkt += 1
    nu = datetime.now(timezone.utc).isoformat()
    return [{"account_id": acc["id"], "skill": skill, "level": level,
             "experience": max(xp.get(skill, 0), 0), "updated_at": nu}
            for skill, level in levels.items()
            if oud.get(skill) != (level, max(xp.get(skill, 0), 0))]


def _namen(lijst: list[str], max_aantal: int = 20) -> str:
    meer = len(lijst) - max_aantal
    return ", ".join(lijst[:max_aantal]) + (f" en nog {meer}" if meer > 0 else "")


def sync_samenvatting(leden: LedenSyncResultaat, levels: LevelSyncResultaat,
                      ranks: WomRankResultaat | None = None, naam: str = "WOM-sync") -> tuple[str, bool]:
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
    if leden.naam_kwijt:
        regels.append("Naam is nu van iemand anders, nieuwe naam onbekend: " + _namen(leden.naam_kwijt)
                      + ". Nog in de clan? Laat het lid zijn naamswijziging doorgeven op Wise Old Man.")
    if ranks and ranks.overgenomen:
        regels.append("Rank overgenomen uit WOM: "
                      + _namen([f"{r.rsn} ({r.van or '?'} → {r.naar})" for r in ranks.overgenomen]))
    if ranks and ranks.afgevinkt:
        regels.append(f"Rank-up in-game gegeven, dus afgevinkt: {_namen(ranks.afgevinkt_namen)}")
    if levels.nieuwe_mijlpalen:
        regels.append(f"Nieuwe 99/max: {_namen([nm.rsn for nm in levels.nieuwe_mijlpalen])}")
    kop = f"{naam}: {leden.wom_leden} leden"
    if not regels:
        return f"{kop}, niets nieuws.", False
    return kop + "\n" + "\n".join(regels), True


def _rank_invoer(lid: dict[str, Any]) -> LidRankInvoer:
    joined = lid.get("joined_clan_at")
    return LidRankInvoer(
        member_id=lid["id"],
        current_rank=lid.get("current_rank"),
        joined_clan_at=date.fromisoformat(joined[:10]) if joined else None,
        status=lid.get("status", "actief"),
        manual_override=bool(lid.get("manual_override")),
        skip_auto_rank_until_eligible=bool(lid.get("skip_auto_rank_until_eligible")),
    )


async def rank_kandidaten(repo: Any, vandaag: date) -> tuple[list[RankKandidaat], list[RankKandidaat]]:
    """Geeft (promoties, vlag_opheffen) terug."""
    tiers = await repo.rank_tiers()
    promoties: list[RankKandidaat] = []
    vlaggen: list[RankKandidaat] = []
    for lid in await repo.alle_leden():
        besluit = beoordeel_lid(_rank_invoer(lid), tiers, vandaag)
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
