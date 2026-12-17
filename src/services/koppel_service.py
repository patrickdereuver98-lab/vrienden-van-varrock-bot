"""Koppelen van Discord-accounts aan RSN's en handmatige ledenwijzigingen.

Geen Discord-code: werkt met ID's als strings en geeft een resultaat met
een Nederlandse boodschap terug die de cog letterlijk kan tonen.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any

from src.services.excel_import import parse_join_datum
from src.services.osrs import normaliseer_rsn
from src.services.rank_engine import dagen_in_clan, volgende_rank


@dataclass(frozen=True)
class Uitkomst:
    ok: bool
    boodschap: str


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

    await repo.werk_lid_bij(eigenaar["id"], {
        "discord_id": discord_id, "discord_name": discord_naam, "status": "actief",
    })
    return Uitkomst(True, f"Gelukt! **{account['rsn']}** is nu gekoppeld aan je Discord. Welkom! 👋")


async def ontkoppel(repo: Any, discord_id: str) -> Uitkomst:
    lid = await repo.lid_op_discord(discord_id)
    if lid is None:
        return Uitkomst(False, "Je bent nog niet gekoppeld.")
    await repo.werk_lid_bij(lid["id"], {"discord_id": None, "status": "koppeling_nodig"})
    namen = ", ".join(a["rsn"] for a in lid.get("member_accounts") or []) or "je account"
    return Uitkomst(True, f"Koppeling met **{namen}** is verwijderd.")


async def zet_joindatum(repo: Any, rsn: str, datum_tekst: str) -> Uitkomst:
    account = await repo.account_op_rsn(normaliseer_rsn(rsn))
    if account is None:
        return Uitkomst(False, f"RSN **{rsn}** niet gevonden.")
    datum, waarschuwing = parse_join_datum(datum_tekst)
    if datum is None:
        return Uitkomst(False, f"Ongeldige datum: {waarschuwing or datum_tekst}. Gebruik JJJJ-MM-DD.")
    await repo.werk_lid_bij(account["member_id"], {"joined_clan_at": datum.isoformat()})
    return Uitkomst(True, f"Join-datum van **{account['rsn']}** staat nu op {datum:%d-%m-%Y}.")


async def zet_rank(repo: Any, rsn: str, rank: str, vastzetten: bool, door: str) -> Uitkomst:
    account = await repo.account_op_rsn(normaliseer_rsn(rsn))
    if account is None:
        return Uitkomst(False, f"RSN **{rsn}** niet gevonden.")
    tiers = {t.name.lower(): t.name for t in await repo.rank_tiers()}
    naam = tiers.get(rank.lower())
    if naam is None:
        return Uitkomst(False, f"Rank '{rank}' bestaat niet.")
    lid = account.get("members") or {}
    await repo.werk_lid_bij(account["member_id"], {
        "current_rank": naam, "manual_override": vastzetten, "skip_auto_rank_until_eligible": False,
    })
    await repo.log_rank_wijziging(account["member_id"], lid.get("current_rank"), naam, f"staff:{door}")
    extra = " en vastgezet (geen automatische wijzigingen meer)" if vastzetten else ""
    return Uitkomst(True, f"**{account['rsn']}** heeft nu rank **{naam}**{extra}.")


async def rank_overzicht(repo: Any, discord_id: str, vandaag: date) -> Uitkomst:
    lid = await repo.lid_op_discord(discord_id)
    if lid is None:
        return Uitkomst(False, "Je bent nog niet gekoppeld. Gebruik `/koppel <rsn>`.")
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
    rest = max(0, nodig - dagen)
    wanneer = "je komt er nu voor in aanmerking!" if rest == 0 else f"nog {rest} dagen te gaan."
    return Uitkomst(True, f"Je rank is **{rank}** en je zit {dagen} dagen in de clan. "
                          f"Volgende rank: **{volgende.name}**, {wanneer}")
