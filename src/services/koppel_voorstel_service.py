"""Suggesties voor koppelen bijhouden: Discord-leden bewaren, matches berekenen en het staffbericht schrijven.

Geen Discord-code: de cog `koppelvoorstel` levert de Discord-leden aan en plaatst de berichten.
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from src.services.koppel_match import ClanLid, DiscordLid, Voorstel, maak_voorstellen
from src.services.koppel_service import ZELF, koppel

# Begin van de berichten (bot_settings): wie al in de clan zat, krijgt geen bericht (alleen het dashboard).
VANAF = "koppel_meldingen_vanaf"
# Na een storing geen berichten meer over leden van langer geleden; die staan in het dashboard.
VENSTER = timedelta(days=7)
MAX_PER_RONDE = 5
# Wie uit de server is: een vast ingevulde RSN en afwijzingen gaan na deze termijn weg (privacybeleid).
BEWAREN = timedelta(days=30)
NURSE = "Nurse"  # nurses zijn alts en hangen aan hun main (les 29), niet aan een Discord-account


def tijd(waarde: Any) -> datetime:
    return datetime.fromisoformat(str(waarde).replace("Z", "+00:00"))


def rsn_van(lid: dict[str, Any]) -> str:
    accounts = lid.get("member_accounts") or []
    acc = next((a for a in accounts if a.get("is_primary")), accounts[0] if accounts else None)
    return (acc or {}).get("rsn") or ""


def zoekt_koppeling(lid: dict[str, Any]) -> bool:
    return (not lid.get("discord_id") and lid.get("status") != "verlaten"
            and lid.get("current_rank") != NURSE and bool(rsn_van(lid)))


@dataclass
class Stand:
    """Wat de cog nodig heeft voor de berichten."""

    leden: dict[str, dict[str, Any]] = field(default_factory=dict)
    voorstellen: dict[str, list[Voorstel]] = field(default_factory=lambda: defaultdict(list))
    # Net gekoppeld op een vooraf opgegeven RSN: member_id → gaf het lid hem zelf op?
    net_gekoppeld: dict[str, bool] = field(default_factory=dict)


async def bewaar_discord_leden(repo: Any, rijen: list[dict[str, Any]]) -> None:
    """`discord_leden` gelijk maken aan de server; schrijft alleen wat veranderde."""
    velden = ("naam", "weergavenaam", "server_sinds")

    def sleutel(r: dict[str, Any]) -> tuple:
        return (r["naam"], r["weergavenaam"], tijd(r["server_sinds"]) if r.get("server_sinds") else None)

    oud = {r["discord_id"]: sleutel(r) for r in await repo.discord_leden()}
    nieuw = {r["discord_id"]: r for r in rijen}
    await repo.zet_discord_leden([{k: r.get(k) for k in ("discord_id", *velden)}
                                  for i, r in nieuw.items() if oud.get(i) != sleutel(r)])
    await repo.verwijder_discord_leden([i for i in oud if i not in nieuw])


async def koppel_vooraf(repo: Any, namen: dict[str, str], nu: datetime) -> tuple[set[str], dict[str, bool]]:
    """Koppel wie vooraf een RSN opgaf (of kreeg van staff) en nu in de clan zit.

    Geeft terug wie nog wacht (discord_id) en wie nu gekoppeld is (member_id → gaf het lid hem zelf op?)."""
    wacht: set[str] = set()
    gekoppeld: dict[str, bool] = {}
    for v in await repo.vooraf():
        discord_id = v["discord_id"]
        if discord_id not in namen:
            if nu - tijd(v["created_at"]) > BEWAREN:
                await repo.verwijder_vooraf(discord_id)
            continue
        account = await repo.account_op_rsn(v["rsn_normalized"])
        if await repo.lid_op_discord(discord_id):
            await repo.verwijder_vooraf(discord_id)  # intussen zelf gekoppeld
        elif account is None or (account.get("members") or {}).get("status") == "verlaten":
            wacht.add(discord_id)
        else:
            uitkomst = await koppel(repo, discord_id, namen[discord_id], v["rsn"])
            await repo.verwijder_vooraf(discord_id)
            if uitkomst.ok:
                gekoppeld[account["member_id"]] = v.get("door") == ZELF
            await repo.log(f"🔗 {v['rsn']} is in de clan en gekoppeld aan {namen[discord_id]} (vooraf ingevuld)."
                           if uitkomst.ok else f"⚠️ {v['rsn']} stond klaar voor {namen[discord_id]}, "
                           "maar is al aan iemand anders gekoppeld.",
                           "info" if uitkomst.ok else "waarschuwing", door=v.get("door"), actie="lid.koppelen")
    return wacht, gekoppeld


async def ververs(repo: Any, rijen: list[dict[str, Any]], zone: str, nu: datetime) -> Stand:
    """Reken de suggesties opnieuw uit en zet ze in `koppel_voorstellen`.

    `rijen` zijn de Discord-leden: discord_id, naam, weergavenaam, globale_naam en server_sinds (ISO of None).
    """
    tz = ZoneInfo(zone)
    await bewaar_discord_leden(repo, rijen)
    genoteerd, gekoppeld = await koppel_vooraf(repo, {r["discord_id"]: r["weergavenaam"] for r in rijen}, nu)
    alle = await repo.alle_leden()
    _, historie = await repo.rsn_kandidaten()
    bestaand = await repo.koppel_voorstellen()
    oude_namen: dict[str, list[str]] = defaultdict(list)
    for h in historie:
        if h.get("member_id") and h.get("oude_rsn"):
            oude_namen[h["member_id"]].append(h["oude_rsn"])
    bezet = {lid["discord_id"] for lid in alle if lid.get("discord_id")}
    leden = [ClanLid(lid["id"], rsn_van(lid),
                     tijd(lid["joined_clan_at"]).date() if lid.get("joined_clan_at") else None,
                     tuple(oude_namen[lid["id"]]))
             for lid in alle if zoekt_koppeling(lid)]
    vrij = [DiscordLid(r["discord_id"], r["naam"], r["weergavenaam"],
                       tijd(r["server_sinds"]).astimezone(tz).date() if r.get("server_sinds") else None,
                       r.get("globale_naam") or "")
            for r in rijen if r["discord_id"] not in bezet | genoteerd]
    nee = {(b["member_id"], b["discord_id"]) for b in bestaand if b.get("afgewezen_op")}
    aanwezig = {r["discord_id"] for r in rijen}
    for b in bestaand:
        if b.get("afgewezen_op") and b["discord_id"] not in aanwezig and nu - tijd(b["afgewezen_op"]) > BEWAREN:
            await repo.verwijder_afwijzing(b["member_id"], b["discord_id"])
    # Honderden namen met elkaar vergelijken: in een thread, zodat de bot blijft reageren.
    nieuw = await asyncio.to_thread(maak_voorstellen, leden, vrij, nee)

    open_ = {(b["member_id"], b["discord_id"]): (b["score"], b["reden"]) for b in bestaand if not b.get("afgewezen_op")}
    doel = {(v.member_id, v.discord_id): v for v in nieuw}
    await repo.zet_koppel_voorstellen([
        {"member_id": v.member_id, "discord_id": v.discord_id, "score": v.score, "reden": v.reden}
        for k, v in doel.items() if open_.get(k) != (v.score, v.reden)])
    for member_id, discord_id in open_.keys() - doel.keys():
        await repo.verwijder_koppel_voorstel(member_id, discord_id)

    stand = Stand(leden={lid["id"]: lid for lid in alle}, net_gekoppeld=gekoppeld)
    for v in nieuw:
        stand.voorstellen[v.member_id].append(v)
    return stand


async def vanaf(repo: Any, aan: bool, nu: datetime) -> datetime | None:
    """Vanaf wanneer nieuwe leden een bericht krijgen; None = nu niets sturen (uit, of de eerste ronde)."""
    opgeslagen = await repo.instelling(VANAF)
    if not aan:
        if opgeslagen:
            await repo.zet_instelling(VANAF, "")
        return None
    if not opgeslagen:
        await repo.zet_instelling(VANAF, nu.isoformat())
        return None
    return max(tijd(opgeslagen), nu - VENSTER)


def nieuwe_leden(stand: Stand, gemeld: set[str], sinds: datetime) -> list[dict[str, Any]]:
    """Nieuwe clanleden zonder koppeling en zonder bericht, oudste eerst."""
    nieuw = [lid for lid in stand.leden.values()
             if zoekt_koppeling(lid) and lid["id"] not in gemeld and tijd(lid["created_at"]) > sinds]
    return sorted(nieuw, key=lambda lid: tijd(lid["created_at"]))[:MAX_PER_RONDE]


# ---------------------------------------------------------------------- teksten (namen al ontdaan van opmaak)
def tekst_open(rsn: str, wie: str | None, reden: str | None) -> str:
    kop = f"🟢 **Nieuw in de clan:** {rsn}"
    if not wie:
        return (f"{kop}\nNog geen match in Discord. Vindt de bot er later een, dan komt die hier te staan. "
                "Weet je het al, kies dan zelf.")
    return f"{kop}\nHoort dit bij **{wie}** in Discord? ({reden})\n✅ koppelen · ❌ klopt niet · of kies zelf"


def tekst_gekoppeld(rsn: str, wie: str, door: str | None = None) -> str:
    return f"🔗 **{rsn}** is gekoppeld aan **{wie}**{f' door {door}' if door else ''}."


def tekst_vanzelf(rsn: str, wie: str, zelf: bool) -> str:
    reden = "gaf deze RSN zelf op" if zelf else "kreeg deze RSN al van staff"
    return (f"🟢 **Nieuw in de clan:** {rsn}\n🔗 Vanzelf gekoppeld aan **{wie}**: die {reden}. "
            "Klopt het niet? Ontkoppelen kan op de ledenkaart in het dashboard.")


def tekst_weg(rsn: str) -> str:
    return f"⚪ **{rsn}** zit niet meer in de clan. Koppelen hoeft niet meer."
