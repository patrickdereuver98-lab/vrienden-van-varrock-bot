"""Koppelen van Discord-accounts aan RSN's en handmatige ledenwijzigingen.

Geen Discord-code: werkt met ID's als strings en geeft een resultaat met
een Nederlandse boodschap terug die de cog letterlijk kan tonen.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import date
from typing import Any

from src.services.excel_import import parse_join_datum
from src.services.osrs import normaliseer_rsn
from src.services.rank_engine import dagen_in_clan, na_verlaging, verdiende_rank, volgende_rank

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Uitkomst:
    ok: bool
    boodschap: str
    wacht: bool = False  # genoteerd: koppelt pas als de RSN in de clan komt
    lid: str | None = None  # member_id, als de cog daarna nog iets met de rollen moet
    van: str | None = None  # rank vóór de wijziging


async def koppel(repo: Any, discord_id: str, discord_naam: str, rsn: str,
                 meerdere_toegestaan: bool = False) -> Uitkomst:
    norm = normaliseer_rsn(rsn)
    if not norm:
        return Uitkomst(False, "Vul een geldige RSN in.")
    account = await repo.account_op_rsn(norm)
    if account is None:
        return Uitkomst(False, (
            f"Ik kan **{rsn}** niet vinden in de clanlijst. Klopt de spelling? Ben je net lid, "
            "vraag staff dan om een `/sync`."
        ))
    eigenaar = account.get("members") or {}
    if eigenaar.get("discord_id") == discord_id:
        return Uitkomst(True, f"**{account['rsn']}** is al aan jou gekoppeld.")
    if eigenaar.get("discord_id"):
        return Uitkomst(False, f"**{account['rsn']}** is al aan iemand anders gekoppeld. Vraag staff om hulp.")
    if eigenaar.get("status") == "verlaten":
        return Uitkomst(False, f"**{account['rsn']}** zit nu niet in de clan. "
                               "Net terug? Probeer het over een uur opnieuw.")

    bestaand = await repo.lid_op_discord(discord_id)
    if bestaand:
        if not meerdere_toegestaan:
            huidig = next((a["rsn"] for a in bestaand.get("member_accounts") or []), "een andere RSN")
            return Uitkomst(False, (
                f"Je bent al gekoppeld aan **{huidig}**. Gebruik eerst `/ontkoppel` als je wilt wisselen."
            ))
        # Later: extra RSN onder hetzelfde lid hangen (schema ondersteunt dit al).
        await repo.werk_account_bij(account["id"], {"member_id": bestaand["id"], "is_primary": False})
        return Uitkomst(True, f"**{account['rsn']}** is als extra account gekoppeld.")

    if not await repo.koppel_lid(eigenaar["id"], discord_id, discord_naam):
        return Uitkomst(False, f"**{account['rsn']}** is net door iemand anders gekoppeld of gewijzigd.")
    return Uitkomst(True, f"Gelukt! **{account['rsn']}** is nu gekoppeld aan je Discord. Welkom! 👋")


ZELF = "zelf"  # koppel_vooraf.door als het lid de RSN zelf opgaf
_RSN = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9 _-]{0,10}[A-Za-z0-9])?")


def _nog_niet_in_clan(account: dict[str, Any] | None) -> bool:
    """Een oud-lid telt als "nog niet in de clan": de bot koppelt als die terugkomt."""
    return account is None or (account.get("members") or {}).get("status") == "verlaten"


async def koppel_zelf(repo: Any, discord_id: str, discord_naam: str, rsn: str) -> Uitkomst:
    """Het lid geeft zijn eigen RSN op. Zit die nog niet in de clan, dan noteert de bot hem en koppelt hij later."""
    norm = normaliseer_rsn(rsn)
    account = await repo.account_op_rsn(norm) if norm else None
    if not norm or not _nog_niet_in_clan(account):
        return await koppel(repo, discord_id, discord_naam, rsn)
    eigenaar = (account.get("members") or {}).get("discord_id") if account else None
    if eigenaar and str(eigenaar) != discord_id:  # een oud-lid houdt zijn koppeling
        return Uitkomst(False, "Die RSN is al aan iemand anders gekoppeld. Vraag staff om hulp.")
    naam = " ".join(rsn.split())
    if not _RSN.fullmatch(naam):
        return Uitkomst(False, "Een RSN is hooguit 12 letters, cijfers, spaties of streepjes.")
    bestaand = await repo.lid_op_discord(discord_id)
    if bestaand:
        huidig = next((a["rsn"] for a in bestaand.get("member_accounts") or []), "een andere RSN")
        return Uitkomst(False, f"Je bent al gekoppeld aan **{huidig}**. "
                               "Gebruik eerst `/ontkoppel` als je wilt wisselen.")
    al = next((v for v in await repo.vooraf() if v["discord_id"] == discord_id), None)
    if al and al.get("door") != ZELF:  # wat staff invulde gaat voor
        return Uitkomst(True, f"Staff heeft je al genoteerd als **{al['rsn']}**. Zodra die RSN in de clan zit, koppel "
                              "ik je vanzelf. Klopt de naam niet? Laat het staff weten.", wacht=True)
    if not await repo.zet_vooraf(discord_id, naam, norm, ZELF):
        return Uitkomst(False, f"**{naam}** is al door iemand anders opgegeven. Vraag staff om hulp.")
    return Uitkomst(True, f"Genoteerd: **{naam}**. Die zie ik nog niet in de clan. Zodra je erin zit, koppel ik je "
                          "vanzelf. Typfout? Geef je RSN dan gewoon opnieuw door.", wacht=True)


async def koppel_door_staff(repo: Any, discord_id: str, discord_naam: str, rsn: str, door: str) -> Uitkomst:
    """Als `koppel`, maar staff mag ook een RSN invullen die (nog) niet in de clan zit: een vriend van de
    clan, of iemand die eerder in Discord zat. De koppeling volgt dan vanzelf zodra Wise Old Man die RSN ziet."""
    norm = normaliseer_rsn(rsn)
    account = await repo.account_op_rsn(norm) if norm else None
    if not norm or not _nog_niet_in_clan(account):
        uitkomst = await koppel(repo, discord_id, discord_naam, rsn)
        if uitkomst.ok and uitkomst.boodschap.startswith("Gelukt"):
            return Uitkomst(True, f"**{rsn.strip()}** is nu gekoppeld aan {discord_naam}.")
        return Uitkomst(uitkomst.ok, uitkomst.boodschap.replace("Je bent", f"{discord_naam} is")
                        .replace("aan jou gekoppeld", f"aan {discord_naam} gekoppeld"))
    naam = " ".join(rsn.split())
    if not _RSN.fullmatch(naam):
        return Uitkomst(False, "Een RSN is hooguit 12 letters, cijfers, spaties of streepjes.")
    if await repo.lid_op_discord(discord_id):
        return Uitkomst(False, f"{discord_naam} is al gekoppeld aan een andere RSN.")
    if not await repo.zet_vooraf(discord_id, naam, norm, door):
        return Uitkomst(False, f"**{naam}** is al genoteerd bij iemand anders. Haal dat eerst weg in het dashboard.")
    return Uitkomst(True, f"**{naam}** zit nu niet in de clan. Ik heb hem bij {discord_naam} genoteerd "
                          "en koppel vanzelf zodra die RSN in de clan komt.", wacht=True)


async def ontkoppel(repo: Any, discord_id: str) -> Uitkomst:
    lid = await repo.lid_op_discord(discord_id)
    if lid is None:
        return Uitkomst(False, "Je bent nog niet gekoppeld.")
    velden: dict[str, Any] = {"discord_id": None}
    if lid.get("status") != "verlaten":  # een oud-lid wordt door ontkoppelen niet weer clanlid
        velden["status"] = "koppeling_nodig"
    await repo.werk_lid_bij(lid["id"], velden)
    namen = ", ".join(a["rsn"] for a in lid.get("member_accounts") or []) or "je account"
    return Uitkomst(True, f"Koppeling met **{namen}** is verwijderd. Je rank-rol in Discord gaat er zo ook af. "
                          "Koppel je opnieuw, dan krijg je hem terug.")


async def zet_joindatum(repo: Any, rsn: str, datum_tekst: str) -> Uitkomst:
    account = await repo.account_op_rsn(normaliseer_rsn(rsn))
    if account is None:
        return Uitkomst(False, f"RSN **{rsn}** niet gevonden.")
    datum, waarschuwing = parse_join_datum(datum_tekst)
    if datum is None:
        return Uitkomst(False, f"Ongeldige datum: {waarschuwing or datum_tekst}. Gebruik JJJJ-MM-DD.")
    await repo.werk_lid_bij(account["member_id"], {"joined_clan_at": datum.isoformat()})
    return Uitkomst(True, f"Join-datum van **{account['rsn']}** staat nu op {datum:%d-%m-%Y}.")


async def zet_rank(repo: Any, rsn: str, rank: str, vastzetten: bool, door: str, vandaag: date) -> Uitkomst:
    account = await repo.account_op_rsn(normaliseer_rsn(rsn))
    if account is None:
        return Uitkomst(False, f"RSN **{rsn}** niet gevonden.")
    tiers = await repo.rank_tiers()
    naam = {t.name.lower(): t.name for t in tiers}.get(rank.lower())
    if naam is None:
        return Uitkomst(False, f"Rank '{rank}' bestaat niet.")
    lid = account.get("members") or {}
    van = lid.get("current_rank")
    volgorde = {t.name: t.sort_order for t in tiers}
    if van in volgorde and volgorde[naam] < volgorde[van]:
        # Net als in het dashboard: de diensttijd mag een verlaging niet meteen terugdraaien.
        joined = date.fromisoformat(lid["joined_clan_at"][:10]) if lid.get("joined_clan_at") else None
        await repo.ruim_na_verlaging(account["member_id"], naam,
                                     *na_verlaging(account["member_id"], tiers, naam, dagen_in_clan(joined, vandaag)))
    await repo.werk_lid_bij(account["member_id"], {
        "current_rank": naam, "manual_override": vastzetten, "skip_auto_rank_until_eligible": False,
    })
    await repo.log_rank_wijziging(account["member_id"], van, naam, f"staff:{door}")
    extra = " en vastgezet (geen automatische wijzigingen meer)" if vastzetten else ""
    return Uitkomst(True, f"**{account['rsn']}** heeft nu rank **{naam}**{extra}.", lid=account["member_id"], van=van)


def eventtekst(winnaars: list[dict[str, Any]]) -> str:
    """Eigen resultaten voor /mijnrank; leeg zonder podiumplek. Zonder losse en drop-events, net als /top."""
    telt = [w for w in winnaars if (w.get("events") or {}).get("type") not in ("LOS", "DROP")]
    podium = [w for w in telt if w.get("positie", 99) <= 3]
    if not podium:
        return ""
    gewonnen = sum(1 for w in podium if w["positie"] == 1)
    return f"\nEvents: **{gewonnen}x** gewonnen, **{len(podium)}x** in de top 3."


async def rank_overzicht(repo: Any, discord_id: str, vandaag: date) -> Uitkomst:
    lid = await repo.lid_op_discord(discord_id)
    if lid is None:
        return Uitkomst(False, "Je bent nog niet gekoppeld. Gebruik `/koppel <rsn>`.")
    namen = [a["rsn_normalized"] for a in lid.get("member_accounts") or [] if a.get("rsn_normalized")]
    try:
        events = eventtekst(await repo.winsten_van(namen)) if namen else ""
    except Exception as fout:  # een extraatje: je rank komt altijd
        log.warning("Eventresultaten ophalen mislukt: %s", type(fout).__name__)
        events = ""
    uitkomst = await _rank_tekst(repo, lid, vandaag)
    return Uitkomst(uitkomst.ok, uitkomst.boodschap + events)


async def _rank_tekst(repo: Any, lid: dict[str, Any], vandaag: date) -> Uitkomst:
    tiers = await repo.rank_tiers()
    joined = date.fromisoformat(lid["joined_clan_at"]) if lid.get("joined_clan_at") else None
    dagen = dagen_in_clan(joined, vandaag)
    rank = lid.get("current_rank") or "onbekend"
    if dagen is None:
        return Uitkomst(True, f"Je rank is **{rank}**. Je join-datum is onbekend; vraag staff om die in te vullen.")
    volgende, nodig = volgende_rank(rank, tiers)
    if volgende is None or nodig is None:
        return Uitkomst(True, f"Je rank is **{rank}** en je zit {dagen} dagen in de clan. "
                              "Dit is een eind- of speciale rank.")
    # Genoeg dagen voor een nog hogere rank? De bot geeft meteen de hoogste verdiende.
    verdiend = verdiende_rank(dagen, tiers)
    if verdiend is not None and verdiend.sort_order > volgende.sort_order:
        volgende, nodig = verdiend, verdiend.min_days or nodig
    rest = max(0, nodig - dagen)
    wanneer = "je komt er nu voor in aanmerking!" if rest == 0 else f"nog {rest} dagen te gaan."
    return Uitkomst(True, f"Je rank is **{rank}** en je zit {dagen} dagen in de clan. "
                          f"Volgende rank: **{volgende.name}**, {wanneer}")


# ---------------------------------------------------------------------- RSN aanvullen
@dataclass(frozen=True)
class RsnKandidaat:
    """Eén RSN uit de clanlijst, voor het aanvullen in slash-commando's."""

    rsn: str
    gekoppeld: bool = False
    verlaten: bool = False
    oude_namen: tuple[str, ...] = ()


def rsn_kandidaten_uit(accounts: list[dict[str, Any]],
                       historie: list[dict[str, Any]]) -> list[RsnKandidaat]:
    """Bouw kandidaten uit `member_accounts` (met `members`) en `rsn_historie`-rijen."""
    oud_per_lid: dict[str, list[str]] = {}
    for rij in historie:
        lid_id, oud = rij.get("member_id"), (rij.get("oude_rsn") or "").strip()
        if lid_id and oud and oud not in oud_per_lid.setdefault(lid_id, []):
            oud_per_lid[lid_id].append(oud)
    uit: list[RsnKandidaat] = []
    for acc in accounts:
        rsn = (acc.get("rsn") or "").strip()
        if not rsn:
            continue
        lid = acc.get("members") or {}
        oude = tuple(o for o in oud_per_lid.get(acc.get("member_id") or "", [])
                     if normaliseer_rsn(o) != normaliseer_rsn(rsn))
        uit.append(RsnKandidaat(rsn=rsn, gekoppeld=bool(lid.get("discord_id")),
                                verlaten=lid.get("status") == "verlaten", oude_namen=oude))
    return uit


def rsn_suggesties(kandidaten: list[RsnKandidaat], invoer: str, *, alleen_vrij: bool = False,
                   max_aantal: int = 25) -> list[tuple[str, str]]:
    """(label, waarde) voor Discord-autocomplete.

    Eerst namen die met de invoer beginnen, dan namen waar de invoer in staat, dan
    treffers op een oude naam ("Nieuw (was Oud)"). De waarde is altijd de huidige RSN.
    `alleen_vrij` laat gekoppelde en vertrokken leden weg (voor /koppel).
    """
    zoek = normaliseer_rsn(invoer)
    treffers: list[tuple[int, str, str, str]] = []
    for k in kandidaten:
        if alleen_vrij and (k.gekoppeld or k.verlaten):
            continue
        naam = normaliseer_rsn(k.rsn)
        extra = " (verlaten)" if k.verlaten else ""
        if not zoek or naam.startswith(zoek):
            treffers.append((0, naam, f"{k.rsn}{extra}", k.rsn))
        elif zoek in naam:
            treffers.append((1, naam, f"{k.rsn}{extra}", k.rsn))
        else:
            oud = next((o for o in k.oude_namen if zoek in normaliseer_rsn(o)), None)
            if oud:
                score = 2 if normaliseer_rsn(oud).startswith(zoek) else 3
                treffers.append((score, naam, f"{k.rsn} (was {oud}){extra}", k.rsn))
    treffers.sort(key=lambda t: (t[0], t[1]))
    return [(label[:100], waarde[:100]) for _, _, label, waarde in treffers[:max_aantal]]
