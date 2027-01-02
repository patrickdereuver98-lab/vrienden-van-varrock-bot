"""Supabase-repository: de enige plek waar de bot met de database praat.

Alle methodes zijn async en geven eenvoudige dicts of dataclasses terug.
Idempotentie zit in unieke sleutels (bv. `announcements_log.dedupe_key`).
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import date, datetime, timedelta, timezone
from typing import Any

from postgrest.exceptions import APIError
from supabase import AsyncClient, acreate_client

from src.services.backup_engine import na_sleutel
from src.services.event_engine import EventInfo, StandRegel, schone_prijzen
from src.services.instellingen import Instellingen, uit_rijen
from src.services.leaderboard import Winnaar
from src.services.osrs import normaliseer_rsn
from src.services.progression_engine import BIJNA_99_MARGE, XP_99
from src.services.rank_engine import RankTier

log = logging.getLogger(__name__)

# Wat een DM van een lid nodig heeft (zie dm_service).
_DM_LID = "discord_id,discord_name,status,current_rank,joined_clan_at,member_accounts(rsn,is_primary)"


def _nu_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _nu_utc() -> str:
    """Zonder "+": dat teken wordt in een filter in de URL een spatie."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _datum(waarde: Any) -> date | None:
    if not waarde:
        return None
    return date.fromisoformat(str(waarde)[:10])


def tijd_van(waarde: Any) -> datetime:
    return datetime.fromisoformat(str(waarde).replace("Z", "+00:00"))


def event_uit_rij(rij: dict[str, Any]) -> EventInfo:
    return EventInfo(
        id=rij["id"], type=rij["type"], title=rij["title"], metric=rij["metric"],
        starts_at=tijd_van(rij["starts_at"]), ends_at=tijd_van(rij["ends_at"]), status=rij["status"],
        prijzen=tuple(schone_prijzen(rij.get("prijzen"))),
        doel=rij.get("doel"),
        doel_winnaars=rij.get("doel_winnaars"),
        aankondiging=str(rij.get("aankondiging") or "").strip(),
        ping_rol_id=str(rij.get("ping_rol_id") or ""),
        locatie=str(rij.get("locatie") or "").strip(),
        meedoen=bool(rij.get("meedoen")),
        teksten={k: str(v).strip() for k, v in (rij.get("teksten") or {}).items() if str(v).strip()},
    )


class Repository:
    def __init__(self, client: AsyncClient) -> None:
        self.db = client

    @classmethod
    async def verbind(cls, url: str, service_key: str) -> Repository:
        return cls(await acreate_client(url, service_key))

    # ------------------------------------------------------------------ instellingen
    async def instellingen(self) -> Instellingen:
        res = await self.db.table("bot_settings").select("key,value").execute()
        return uit_rijen({r["key"]: r["value"] for r in res.data})

    async def instelling(self, key: str) -> Any:
        res = await self.db.table("bot_settings").select("value").eq("key", key).limit(1).execute()
        return res.data[0]["value"] if res.data else None

    async def zet_instelling(self, key: str, value: Any) -> None:
        await self.db.table("bot_settings").upsert({"key": key, "value": value}).execute()

    # ------------------------------------------------------------------ ledenomgeving (vriendenvv.nl)
    async def _alle_discord_ids(self, tabel: str, **filters: str) -> set[str]:
        """Per 1000, want meer geeft Supabase niet in één keer."""
        uit: set[str] = set()
        start = 0
        while True:
            vraag = self.db.table(tabel).select("discord_id").not_.is_("discord_id", "null")
            for kolom, waarde in filters.items():
                vraag = vraag.eq(kolom, waarde)
            res = await vraag.order("discord_id").range(start, start + 999).execute()
            uit.update(str(r["discord_id"]) for r in res.data)
            if len(res.data) < 1000:
                return uit
            start += 1000

    async def vertrokken_discord_ids(self) -> set[str]:
        return await self._alle_discord_ids("members", status="verlaten")

    async def _trek_leden_toegang_in(self, discord_ids: list[str]) -> None:
        """Lijst, sessies en openstaande codes: een teruggegeven rol laat niets herleven."""
        for i in range(0, len(discord_ids), 100):
            deel = discord_ids[i:i + 100]
            for tabel in ("leden_toegang", "leden_sessies", "leden_inlog"):
                await self.db.table(tabel).delete().in_("discord_id", deel).execute()

    async def zet_leden_toegang(self, guild_id: str, mag: set[str]) -> None:
        """Eerst intrekken, dan toevoegen en pas daarna de stand verversen: mislukt iets, dan veroudert die."""
        nu = await self._alle_discord_ids("leden_toegang")
        # Ook sessies van wie al niet meer op de lijst staat (eerder half mislukt intrekken).
        weg = (nu | await self._alle_discord_ids("leden_sessies")) - mag
        await self._trek_leden_toegang_in(sorted(weg))
        if erbij := sorted(mag - nu):
            await self.db.table("leden_toegang").upsert([{"discord_id": i} for i in erbij]).execute()
        await self.db.table("leden_toegang_stand").upsert(
            {"id": 1, "guild_id": guild_id, "bijgewerkt_op": _nu_iso()}).execute()

    async def zet_lid_toegang(self, discord_id: str, mag: bool) -> None:
        if mag:
            await self.db.table("leden_toegang").upsert({"discord_id": discord_id}).execute()
        else:
            await self._trek_leden_toegang_in([discord_id])

    async def ruim_leden_sessies_op(self) -> None:
        for tabel in ("leden_inlog", "leden_sessies"):
            await self.db.table(tabel).delete().lt("verloopt_op", _nu_utc()).execute()

    # ------------------------------------------------------------------ teksten
    async def teksten(self) -> dict[str, str]:
        res = await self.db.table("bot_texts").select("key,inhoud").execute()
        return {r["key"]: r["inhoud"] for r in res.data}

    # ------------------------------------------------------------------ logboek
    async def log(self, bericht: str, niveau: str = "info", *, door: str | None = None,
                  actie: str | None = None) -> None:
        """Regel in `bot_log` (zichtbaar in het dashboard). Mag nooit de bot laten crashen.

        `door` = wie het vroeg (dashboardgebruiker of Discord-naam); leeg = de bot zelf.
        """
        try:
            await self.db.table("bot_log").insert(
                {"bericht": bericht[:2000], "niveau": niveau, "bron": "bot", "door": door,
                 "actie": actie}).execute()
        except Exception as fout:
            log.warning("Logboekregel niet opgeslagen: %s", type(fout).__name__)

    async def tabel_inhoud(self, tabel: str, sleutel: Sequence[str]) -> list[dict[str, Any]]:
        """Alle rijen van een tabel voor de back-up. Bladert op de primaire sleutel, niet op rijnummer."""
        uit: list[dict[str, Any]] = []
        while True:
            vraag = self.db.table(tabel).select("*")
            for kolom in sleutel:
                vraag = vraag.order(kolom)
            if uit:
                vraag = vraag.or_(na_sleutel(sleutel, uit[-1]))
            res = await vraag.limit(1000).execute()
            uit.extend(res.data)
            if len(res.data) < 1000:
                return uit

    # ------------------------------------------------------------------ verzendlog
    async def bewaar_verzonden(self, rij: dict[str, Any]) -> None:
        await self.db.table("bot_verzonden").upsert(rij, on_conflict="message_id").execute()

    async def werk_verzonden_bij(self, message_id: str, tekst: str, op: str) -> bool:
        """False = dit bericht staat (nog) niet in het log."""
        res = await (self.db.table("bot_verzonden").update({"tekst": tekst, "bewerkt_op": op})
                     .eq("message_id", message_id).execute())
        return bool(res.data)

    async def ruim_verzonden_op(self, voor: datetime) -> None:
        grens = voor.isoformat()
        await (self.db.table("bot_verzonden").delete().lt("created_at", grens)
               .or_(f'bewerkt_op.is.null,bewerkt_op.lt."{grens}"').execute())

    # ------------------------------------------------------------------ ranks
    async def rank_tiers(self) -> list[RankTier]:
        res = await self.db.table("rank_tiers").select("*").order("sort_order").execute()
        return [
            RankTier(r["name"], r["sort_order"], r["min_days"], r["is_auto"], r["is_endpoint"], r["discord_role_id"])
            for r in res.data
        ]

    async def zet_rank_rol(self, rank: str, role_id: str | None) -> bool:
        res = await self.db.table("rank_tiers").update({"discord_role_id": role_id}).eq("name", rank).execute()
        return bool(res.data)

    async def zet_rank_dagen(self, rank: str, dagen: int) -> bool:
        res = await (self.db.table("rank_tiers").update({"min_days": dagen})
                     .eq("name", rank).eq("is_auto", True).execute())
        return bool(res.data)

    # ------------------------------------------------------------------ leden
    async def alle_leden(self) -> list[dict[str, Any]]:
        res = await self.db.table("members").select("*, member_accounts(*)").execute()
        return res.data

    async def lid_op_discord(self, discord_id: str) -> dict[str, Any] | None:
        res = await (self.db.table("members").select("*, member_accounts(*)")
                     .eq("discord_id", discord_id).limit(1).execute())
        return res.data[0] if res.data else None

    async def lid(self, member_id: str) -> dict[str, Any] | None:
        res = await self.db.table("members").select("*").eq("id", member_id).limit(1).execute()
        return res.data[0] if res.data else None

    async def account_op_rsn(self, rsn_normalized: str) -> dict[str, Any] | None:
        res = await (self.db.table("member_accounts").select("*, members(*)")
                     .eq("rsn_normalized", rsn_normalized).limit(1).execute())
        return res.data[0] if res.data else None

    async def rsn_kandidaten(self) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """Alle RSN's met koppelstatus en de oude namen, voor het aanvullen in slash-commando's."""
        accounts: list[dict[str, Any]] = []
        for start in range(0, 3000, 1000):  # Supabase geeft hooguit 1000 rijen per verzoek
            res = await (self.db.table("member_accounts").select("rsn,member_id,members(discord_id,status)")
                         .order("rsn").range(start, start + 999).execute())
            accounts += res.data
            if len(res.data) < 1000:
                break
        historie = await (self.db.table("rsn_historie").select("member_id,oude_rsn")
                          .order("gewijzigd_op", desc=True).limit(1000).execute())
        return accounts, historie.data

    async def maak_lid(self, velden: dict[str, Any]) -> dict[str, Any]:
        res = await self.db.table("members").insert(velden).execute()
        return res.data[0]

    async def werk_lid_bij(self, member_id: str, velden: dict[str, Any]) -> None:
        await self.db.table("members").update(velden).eq("id", member_id).execute()

    async def koppel_lid(self, member_id: str, discord_id: str, discord_naam: str) -> bool:
        """Alleen als het lid nog vrij is en in de clan zit; False = net door iemand anders gewijzigd."""
        try:
            res = await (self.db.table("members")
                         .update({"discord_id": discord_id, "discord_name": discord_naam, "status": "actief"})
                         .eq("id", member_id).is_("discord_id", "null").neq("status", "verlaten").execute())
        except APIError as fout:
            if fout.code == "23505":  # dit Discord-account hangt al aan een ander lid
                return False
            raise
        return bool(res.data)

    async def maak_account(self, velden: dict[str, Any]) -> dict[str, Any]:
        res = await self.db.table("member_accounts").insert(velden).execute()
        return res.data[0]

    async def werk_account_bij(self, account_id: str, velden: dict[str, Any]) -> None:
        await self.db.table("member_accounts").update(velden).eq("id", account_id).execute()

    async def log_rank_wijziging(self, member_id: str, van: str | None, naar: str, bron: str) -> None:
        await self.db.table("rank_history").insert(
            {"member_id": member_id, "from_rank": van, "to_rank": naar, "source": bron}
        ).execute()

    # ------------------------------------------------------------------ skills
    async def skill_levels(self, account_ids: list[str] | None = None) -> dict[str, dict[str, tuple[int, int]]]:
        """{account_id: {skill: (level, experience)}}, voor alle of de genoemde accounts (gepagineerd)."""
        uit: dict[str, dict[str, tuple[int, int]]] = {}
        if account_ids is not None and not account_ids:
            return uit
        start = 0
        while True:
            vraag = self.db.table("skill_levels").select("account_id,skill,level,experience")
            if account_ids is not None:
                vraag = vraag.in_("account_id", account_ids)
            res = await vraag.order("account_id").order("skill").range(start, start + 999).execute()
            for r in res.data:
                uit.setdefault(r["account_id"], {})[r["skill"]] = (r["level"], int(r["experience"] or 0))
            if len(res.data) < 1000:
                return uit
            start += 1000

    async def accounts_op_wom_ids(self, wom_ids: list[int]) -> list[dict[str, Any]]:
        res = await self.db.table("member_accounts").select("*, members(*)").in_("wom_player_id", wom_ids).execute()
        return res.data

    async def bijna_99_spelers(self) -> set[int]:
        """WOM-id's van spelers die in minstens één skill vlak voor 99 zitten."""
        uit: set[int] = set()
        start = 0
        while True:
            res = await (self.db.table("skill_levels").select("member_accounts(wom_player_id)")
                         .gte("experience", XP_99 - BIJNA_99_MARGE).lt("experience", XP_99)
                         .order("account_id").order("skill").range(start, start + 999).execute())
            uit.update(int(r["member_accounts"]["wom_player_id"]) for r in res.data
                       if (r.get("member_accounts") or {}).get("wom_player_id"))
            if len(res.data) < 1000:
                return uit
            start += 1000

    async def sla_levels_op(self, rijen: list[dict[str, Any]]) -> None:
        for i in range(0, len(rijen), 500):
            await self.db.table("skill_levels").upsert(rijen[i:i + 500]).execute()

    # ------------------------------------------------------------------ meldingen
    async def gelogde_sleutels(self, prefix: str) -> set[str]:
        uit: set[str] = set()
        start = 0
        while True:
            res = await (self.db.table("announcements_log").select("dedupe_key")
                         .like("dedupe_key", f"{prefix}%").range(start, start + 999).execute())
            uit.update(r["dedupe_key"] for r in res.data)
            if len(res.data) < 1000:
                return uit
            start += 1000

    async def claim_melding(self, kind: str, dedupe_key: str, *, member_id: str | None = None,
                            event_id: str | None = None, payload: dict | None = None,
                            posted: bool = True) -> bool:
        """Leg een melding vast. Geeft False als de sleutel al bestond (dan niet posten)."""
        res = await self.db.table("announcements_log").upsert(
            {"kind": kind, "dedupe_key": dedupe_key, "member_id": member_id, "event_id": event_id,
             "payload": payload or {}, "posted": posted},
            on_conflict="dedupe_key", ignore_duplicates=True,
        ).execute()
        return bool(res.data)

    async def ruim_na_verlaging(self, member_id: str, rank: str, wissen: list[str], bezet: list[str]) -> None:
        """Zie `rank_engine.na_verlaging`. Ook nooit een felicitatie-DM om een verlaging."""
        if wissen:
            await self.db.table("announcements_log").delete().in_("dedupe_key", wissen).execute()
        rijen = [{"kind": "rank_up", "dedupe_key": s, "member_id": member_id, "posted": False} for s in bezet]
        rijen.append({"kind": "dm", "dedupe_key": f"dm:rank:{member_id}:{rank}", "member_id": member_id,
                      "posted": False})
        await self.db.table("announcements_log").upsert(rijen, on_conflict="dedupe_key",
                                                        ignore_duplicates=True).execute()

    async def bevestig_melding(self, dedupe_key: str, channel_id: int | None, message_id: int | None) -> None:
        await self.db.table("announcements_log").update(
            {"channel_id": str(channel_id) if channel_id else None,
             "message_id": str(message_id) if message_id else None}
        ).eq("dedupe_key", dedupe_key).execute()

    async def meldingen(self, ids: list[int]) -> list[dict[str, Any]]:
        if not ids:
            return []
        res = await (self.db.table("announcements_log").select("id,kind,channel_id,message_id,afgevinkt_op")
                     .in_("id", ids).execute())
        return res.data

    async def meldingen_op_bericht(self, message_id: str) -> list[dict[str, Any]]:
        """Alle meldingen in één Discord-bericht (een rank-up-dagbericht bevat er meerdere)."""
        res = await (self.db.table("announcements_log").select("id,kind,afgevinkt_op")
                     .eq("message_id", message_id).execute())
        return res.data

    async def rank_net_aangepast(self, member_id: str, sinds: datetime) -> bool:
        """Is de rank van dit lid sinds `sinds` gewijzigd in de bot, of een rank-up afgevinkt?"""
        gewijzigd = await (self.db.table("rank_history").select("id").eq("member_id", member_id)
                           .gte("changed_at", sinds.isoformat()).limit(1).execute())
        if gewijzigd.data:
            return True
        afgevinkt = await (self.db.table("announcements_log").select("id").eq("member_id", member_id)
                           .eq("kind", "rank_up").gte("afgevinkt_op", sinds.isoformat()).limit(1).execute())
        return bool(afgevinkt.data)

    async def open_rankups(self) -> list[dict[str, Any]]:
        """Gemelde rank-ups die nog niet zijn afgevinkt (zonder die uit de testmodus)."""
        res = await (self.db.table("announcements_log").select("id,member_id,payload")
                     .eq("kind", "rank_up").eq("posted", True).is_("afgevinkt_op", "null")
                     .not_.is_("message_id", "null").not_.like("dedupe_key", "test:%").limit(1000).execute())
        return res.data

    _RANKUP_RIJ = "id,payload,created_at,channel_id,message_id,afgevinkt_op,members(status)"

    async def open_rankup_meldingen(self, test: bool) -> list[dict[str, Any]]:
        """Alle geplaatste rank-ups die nog niet zijn toegekend, uit de testmodus of juist niet."""
        vraag = (self.db.table("announcements_log").select(self._RANKUP_RIJ).eq("kind", "rank_up")
                 .eq("posted", True).is_("afgevinkt_op", "null").not_.is_("message_id", "null"))
        vraag = vraag.like("dedupe_key", "test:%") if test else vraag.not_.like("dedupe_key", "test:%")
        return (await vraag.order("created_at").order("id").limit(1000).execute()).data

    async def rankups_op_bericht(self, message_id: str) -> list[dict[str, Any]]:
        res = await (self.db.table("announcements_log").select(self._RANKUP_RIJ).eq("kind", "rank_up")
                     .eq("message_id", message_id).order("created_at").order("id").execute())
        return res.data

    async def verplaats_meldingen(self, ids: list[int], channel_id: int, message_id: int) -> None:
        await (self.db.table("announcements_log")
               .update({"channel_id": str(channel_id), "message_id": str(message_id)})
               .in_("id", ids).execute())

    async def vink_melding_af(self, melding_id: int, door: str) -> None:
        await (self.db.table("announcements_log")
               .update({"afgevinkt_op": datetime.now(timezone.utc).isoformat(), "afgevinkt_door": door})
               .eq("id", melding_id).is_("afgevinkt_op", "null").execute())

    async def hangende_claims(self, kinds: Sequence[str], nu: datetime, wacht: timedelta,
                             dagen: int = 2) -> list[dict[str, Any]]:
        """Geclaimd maar nooit bevestigd (herstart, time-out of storing); hooguit `dagen` oud."""
        res = await (self.db.table("announcements_log")
                     .select("id,kind,dedupe_key,member_id,event_id,payload,created_at")
                     .in_("kind", list(kinds)).eq("posted", True).is_("message_id", "null")
                     .lt("created_at", (nu - wacht).isoformat())
                     .gt("created_at", (nu - timedelta(days=dagen)).isoformat())
                     .order("created_at").limit(100).execute())
        return res.data

    async def is_bevestigd(self, dedupe_key: str) -> bool:
        """False zolang een geclaimde melding nog geen bericht heeft. Bewust niet gepost telt als klaar."""
        res = await (self.db.table("announcements_log").select("posted,message_id")
                     .eq("dedupe_key", dedupe_key).limit(1).execute())
        return bool(res.data) and (not res.data[0]["posted"] or bool(res.data[0]["message_id"]))

    async def markeer_niet_gepost(self, dedupe_key: str) -> None:
        await (self.db.table("announcements_log").update({"posted": False})
               .eq("dedupe_key", dedupe_key).execute())

    async def geef_claim_vrij(self, dedupe_key: str) -> None:
        """Bij een mislukte post: claim weghalen zodat een volgende run het opnieuw probeert."""
        await self.db.table("announcements_log").delete().eq("dedupe_key", dedupe_key).execute()

    # ------------------------------------------------------------------ persoonlijke DM's
    async def bestaande_sleutels(self, sleutels: list[str]) -> set[str]:
        """Welke van deze dedupe-sleutels staan al in het meldingen-log?"""
        uit: set[str] = set()
        for i in range(0, len(sleutels), 100):
            res = await (self.db.table("announcements_log").select("dedupe_key")
                         .in_("dedupe_key", sleutels[i:i + 100]).execute())
            uit.update(r["dedupe_key"] for r in res.data)
        return uit

    async def gemelde_rankups(self, sinds: datetime) -> list[dict[str, Any]]:
        """Rank-ups die de bot sinds `sinds` heeft doorgevoerd en in Discord gemeld."""
        res = await (self.db.table("announcements_log")
                     .select(f"id,dedupe_key,payload,member_id,created_at,members({_DM_LID})")
                     .eq("kind", "rank_up").eq("posted", True).not_.is_("message_id", "null")
                     .gt("created_at", sinds.isoformat()).order("created_at").limit(500).execute())
        return res.data

    async def staff_rankwijzigingen(self, sinds: datetime) -> list[dict[str, Any]]:
        """Ranks die staff zelf zette (dashboard of /zetrank)."""
        res = await (self.db.table("rank_history")
                     .select(f"id,member_id,from_rank,to_rank,changed_at,members({_DM_LID})")
                     .like("source", "staff:%").gt("changed_at", sinds.isoformat())
                     .order("changed_at").limit(500).execute())
        return res.data

    async def winnaars_sinds(self, sinds: datetime) -> list[dict[str, Any]]:
        """Winnaars van events waarvan de uitslag in Discord staat (status 'afgelopen')."""
        res = await (self.db.table("event_winners")
                     .select("event_id,positie,rsn,rsn_normalized,gained,prijs,created_at,"
                             "events!inner(type,title,metric,status)")
                     .eq("events.status", "afgelopen").gt("created_at", sinds.isoformat())
                     .order("created_at").limit(1000).execute())
        return res.data

    async def winsten_van(self, rsns: list[str]) -> list[dict[str, Any]]:
        """Podiumplekken en prijzen van deze accounts, van afgelopen events."""
        res = await (self.db.table("event_winners").select("positie,events!inner(type,status)")
                     .in_("rsn_normalized", rsns).eq("events.status", "afgelopen").limit(1000).execute())
        return res.data

    async def leden_op_rsns(self, rsns: list[str]) -> dict[str, dict[str, Any]]:
        """rsn_normalized → lid (met accounts)."""
        uit: dict[str, dict[str, Any]] = {}
        for i in range(0, len(rsns), 100):
            res = await (self.db.table("member_accounts").select(f"rsn_normalized,members(id,{_DM_LID})")
                         .in_("rsn_normalized", rsns[i:i + 100]).execute())
            uit.update({r["rsn_normalized"]: r["members"] for r in res.data if r.get("members")})
        return uit

    # ------------------------------------------------------------------ events
    async def maak_event(self, velden: dict[str, Any]) -> dict[str, Any]:
        res = await self.db.table("events").insert(velden).execute()
        return res.data[0]

    async def te_herhalen_events(self) -> list[dict[str, Any]]:
        """Afgelopen wekelijkse events waarvan de volgende nog niet klaarstaat."""
        res = await (self.db.table("events").select("*").eq("herhaal", True).eq("status", "afgelopen")
                     .order("ends_at").limit(20).execute())
        return res.data

    async def herhaal_event(self, oud: dict[str, Any], starts_at: datetime, ends_at: datetime) -> dict[str, Any] | None:
        """Zet het volgende event van een wekelijkse reeks klaar. None als dat al gebeurd was."""
        velden = {k: oud.get(k) for k in (
            "type", "title", "metric", "bron", "created_by", "prijzen", "doel", "doel_winnaars", "aankondiging",
            "teksten", "locatie", "meedoen", "ping_rol_id")}
        nieuw: dict[str, Any] | None = None
        try:
            nieuw = await self.maak_event({
                **velden, "starts_at": starts_at.isoformat(), "ends_at": ends_at.isoformat(), "status": "gepland",
                "herhaal": True, "herhaald_van": oud["id"]})
        except APIError as fout:
            if fout.code != "23505":
                raise
        await self.werk_event_bij(oud["id"], {"herhaal": False})  # de reeks gaat verder bij het nieuwe event
        return nieuw

    async def bewaar_aankondiging(self, event_id: str, tekst: str) -> None:
        """Alleen invullen als staff er intussen niet zelf een tekst heeft neergezet."""
        await (self.db.table("events").update({"aankondiging": tekst})
               .eq("id", event_id).is_("aankondiging", "null").execute())

    async def werk_event_bij(self, event_id: str, velden: dict[str, Any]) -> None:
        await self.db.table("events").update(velden).eq("id", event_id).execute()

    async def event(self, event_id: str) -> dict[str, Any] | None:
        res = await self.db.table("events").select("*").eq("id", event_id).limit(1).execute()
        return res.data[0] if res.data else None

    # ------------------------------------------------------------------ AI-concepten en voorbeelden
    async def ai_concept(self, concept_id: str) -> dict[str, Any] | None:
        res = await self.db.table("ai_concepten").select("*").eq("id", concept_id).limit(1).execute()
        return res.data[0] if res.data else None

    async def werk_ai_concept_bij(self, concept_id: str, velden: dict[str, Any], *,
                                  alleen_als: str | None = None) -> None:
        """Concept bijwerken; met `alleen_als` alleen als het nog die status heeft (staff kan het
        intussen hebben weggegooid of opnieuw hebben gevraagd)."""
        q = self.db.table("ai_concepten").update({**velden, "bijgewerkt_op": _nu_iso()}).eq("id", concept_id)
        if alleen_als:
            q = q.eq("status", alleen_als)
        await q.execute()

    async def herstel_hangende_concepten(self) -> None:
        """Na een herstart: concepten die op 'schrijven' of 'plaatsen' bleven hangen terug naar 'klaar'.

        Staat de opdracht nog in de wachtrij, dan hangt er niets: de bot voert hem zo gewoon uit.
        Concepten van de laatste minuut blijven staan, want hun opdracht kan nog onderweg zijn.
        """
        net = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
        wacht = await (self.db.table("bot_opdrachten").select("payload").eq("status", "wachtend")
                       .in_("soort", ["ai_concept", "event_bericht"]).execute())
        ids = {str((r.get("payload") or {}).get("concept_id") or "") for r in wacht.data or []} - {""}
        q = self.db.table("ai_concepten").update({
            "status": "klaar", "fout": "Onderbroken door een herstart van de bot. Kijk de tekst na en probeer opnieuw.",
            "bijgewerkt_op": _nu_iso(),
        }).in_("status", ["schrijven", "plaatsen"]).lt("bijgewerkt_op", net)
        if ids:
            q = q.not_.in_("id", sorted(ids))
        await q.execute()

    async def ai_voorbeelden(self) -> list[dict[str, Any]]:
        """Actieve voorbeelden en lessen voor Gemini (nieuwste eerst, max. 1000)."""
        res = await (self.db.table("ai_voorbeelden").select("soort,event_type,situatie,tekst,oordeel,actief,created_at")
                     .eq("actief", True).order("created_at", desc=True).limit(1000).execute())
        return res.data or []

    async def bewaar_aankondigingen(self, teksten: list[str], door: str | None) -> None:
        await self.db.table("ai_voorbeelden").insert(
            [{"soort": "aankondiging", "tekst": t, "bron": "handmatig", "door": door} for t in teksten]).execute()

    async def ai_voorbeeld_teksten(self) -> list[str]:
        res = await self.db.table("ai_voorbeelden").select("tekst").limit(2000).execute()
        return [r["tekst"] for r in res.data or []]

    # ------------------------------------------------------------------ berichten en polls
    async def bericht_templates(self) -> list[dict[str, Any]]:
        """Vaste templates; die laten Gemini ook zien hoe een bericht of poll eruitziet."""
        res = await self.db.table("bericht_templates").select("naam,soort,inhoud").order("volgorde").limit(30).execute()
        return res.data or []

    async def verzonden_bericht(self, bericht_id: str) -> dict[str, Any] | None:
        res = await self.db.table("verzonden_berichten").select("*").eq("id", bericht_id).limit(1).execute()
        return res.data[0] if res.data else None

    async def maak_verzonden_bericht(self, velden: dict[str, Any]) -> dict[str, Any]:
        res = await self.db.table("verzonden_berichten").insert(velden).execute()
        return res.data[0]

    async def werk_verzonden_bericht_bij(self, bericht_id: str, velden: dict[str, Any]) -> None:
        await self.db.table("verzonden_berichten").update(velden).eq("id", bericht_id).execute()

    async def wissel_deelname(self, event_id: str, discord_id: str, naam: str) -> bool:
        """Aanmelden, of afmelden als het lid al meedeed. True = doet nu mee."""
        weg = await (self.db.table("event_deelnemers").delete()
                     .eq("event_id", event_id).eq("discord_id", discord_id).execute())
        if weg.data:
            return False
        await self.db.table("event_deelnemers").upsert(
            {"event_id": event_id, "discord_id": discord_id, "naam": naam[:80]}).execute()
        return True

    async def deelnemers(self, event_id: str) -> list[str]:
        """Namen van wie meedoet, op volgorde van aanmelden."""
        res = await (self.db.table("event_deelnemers").select("naam").eq("event_id", event_id)
                     .order("created_at").limit(1000).execute())
        return [r["naam"] for r in res.data]

    async def te_annuleren_events(self) -> list[dict[str, Any]]:
        """Events die via het dashboard geannuleerd zijn en nog verwerkt moeten worden."""
        res = await self.db.table("events").select("*").eq("status", "annuleren").execute()
        return res.data

    async def sla_winnaars_op(self, event_id: str, regels: list[StandRegel],
                              prijzen: dict[str, str] | None = None) -> None:
        """Podium en prijswinnaars; `prijzen` = {rsn: prijs}."""
        if not regels:
            return
        prijzen = prijzen or {}
        await self.db.table("event_winners").upsert([
            {"event_id": event_id, "positie": r.positie, "rsn": r.rsn,
             "rsn_normalized": normaliseer_rsn(r.rsn), "gained": r.gained, "prijs": prijzen.get(r.rsn)}
            for r in regels
        ]).execute()

    async def winnaars(self) -> list[Winnaar]:
        res = await (self.db.table("event_winners")
                     .select("positie,rsn,gained,events(type,title,metric,ends_at)").execute())
        return [
            Winnaar(r["events"]["type"], r["events"]["title"], r["events"]["metric"],
                    tijd_van(r["events"]["ends_at"]), r["positie"], r["rsn"], r["gained"])
            for r in res.data if r.get("events")
        ]

    async def lopende_events(self) -> list[dict[str, Any]]:
        """Geplande en lopende BOTW-, SOTW- en losse events. Drop-events hebben hun eigen cog (drop_events)."""
        res = await (self.db.table("events").select("*").in_("status", ["gepland", "actief"])
                     .neq("type", "DROP").order("starts_at").execute())
        return res.data

    async def alle_open_events(self) -> list[dict[str, Any]]:
        """Geplande en lopende events van elke soort (ook drop-events), voor lijsten in Discord."""
        res = await (self.db.table("events").select("*").in_("status", ["gepland", "actief"])
                     .order("starts_at").limit(50).execute())
        return res.data

    # ------------------------------------------------------------------ drop-events
    async def open_drop_events(self) -> list[dict[str, Any]]:
        res = await (self.db.table("events").select("*").eq("type", "DROP").in_("status", ["gepland", "actief"])
                     .order("starts_at").execute())
        return res.data

    async def maak_drop_inzending(self, velden: dict[str, Any]) -> dict[str, Any] | None:
        """Nieuwe inzending; None als dezelfde screenshot al eerder is ingediend (unieke hash)."""
        res = await self.db.table("event_inzendingen").upsert(
            velden, on_conflict="event_id,hash", ignore_duplicates=True).execute()
        return res.data[0] if res.data else None

    async def hash_bij_ander_event(self, hash_: str, event_id: str) -> bool:
        """Is precies deze screenshot al eens bij een ander drop-event ingeleverd?"""
        res = await (self.db.table("event_inzendingen").select("id").eq("hash", hash_).neq("event_id", event_id)
                     .limit(1).execute())
        return bool(res.data)

    async def verwijder_drop_inzendingen(self, message_id: str) -> int:
        """Speler haalde zijn screenshot uit Discord: inzending(en) weg, zodat een nieuwe post vers telt."""
        res = await (self.db.table("event_inzendingen").delete().eq("message_id", message_id)
                     .in_("status", ["goedgekeurd", "twijfel", "afgekeurd"]).execute())
        return len(res.data or [])

    async def drop_inzendingen_van_bericht(self, message_id: str) -> list[dict[str, Any]]:
        res = await (self.db.table("event_inzendingen").select("id,event_id,status,items,rsn,naam,bron")
                     .eq("message_id", message_id).execute())
        return res.data

    async def werk_drop_inzending_bij(self, inzending_id: str, velden: dict[str, Any]) -> None:
        await self.db.table("event_inzendingen").update(velden).eq("id", inzending_id).execute()

    async def drop_inzendingen(self, event_id: str) -> list[dict[str, Any]]:
        res = await (self.db.table("event_inzendingen")
                     .select("id,status,bron,member_id,discord_id,naam,rsn,items,screenshot_tijd,created_at,gemeld,"
                             "channel_id,message_id,reden,beoordeeld_door")
                     .eq("event_id", event_id).order("created_at").limit(2000).execute())
        return res.data

    async def primaire_rsns(self, member_ids: list[str]) -> dict[str, str]:
        """member_id → primaire RSN (weergavenaam), voor de stand."""
        uniek = sorted(set(member_ids))[:500]
        if not uniek:
            return {}
        res = await (self.db.table("member_accounts").select("member_id,rsn,is_primary")
                     .in_("member_id", uniek).execute())
        uit: dict[str, str] = {}
        for r in sorted(res.data, key=lambda r: not r.get("is_primary")):
            uit.setdefault(r["member_id"], r["rsn"])
        return uit

    async def sla_drop_winnaars_op(self, event_id: str, rijen: list[dict[str, Any]]) -> None:
        """Alle spelers met een prijs in `event_winners` (dan werkt 'prijs uitgekeerd' op Winnaars)."""
        if rijen:
            await self.db.table("event_winners").upsert(rijen, on_conflict="event_id,rsn_normalized").execute()

    # ------------------------------------------------------------------ bingo
    async def actieve_bingo(self) -> dict[str, Any] | None:
        res = await self.db.table("bingos").select("*").eq("status", "actief").limit(1).execute()
        return res.data[0] if res.data else None

    async def actieve_teamnamen(self) -> list[str]:
        """Teamnamen van de lopende bingo (voor het aanvullen in /bingo)."""
        bingo = await self.actieve_bingo()
        if not bingo:
            return []
        res = await self.db.table("bingo_teams").select("naam").eq("bingo_id", bingo["id"]).order("naam").execute()
        return [r["naam"] for r in res.data]

    async def bingo(self, bingo_id: str) -> dict[str, Any] | None:
        res = await self.db.table("bingos").select("*").eq("id", bingo_id).limit(1).execute()
        return res.data[0] if res.data else None

    async def bingo_details(self, bingo_id: str) -> tuple[list[dict], list[dict], list[dict]]:
        """(vakjes, teams, inzendingen zonder afgekeurde) van een bingo."""
        vakjes = await (self.db.table("bingo_vakjes").select("*").eq("bingo_id", bingo_id)
                        .order("positie").execute())
        teams = await self.db.table("bingo_teams").select("*").eq("bingo_id", bingo_id).order("naam").execute()
        inz = await (self.db.table("bingo_inzendingen")
                     .select("id,team_id,vakje_id,status,bron,naam,item,aantal,created_at,channel_id,message_id")
                     .eq("bingo_id", bingo_id).neq("status", "afgekeurd").execute())
        return vakjes.data, teams.data, inz.data

    async def maak_inzending(self, velden: dict[str, Any]) -> dict[str, Any] | None:
        """Nieuwe inzending; None als dezelfde screenshot al eerder is ingediend (unieke hash)."""
        res = await self.db.table("bingo_inzendingen").upsert(
            velden, on_conflict="bingo_id,hash", ignore_duplicates=True).execute()
        return res.data[0] if res.data else None

    async def aantal_inzendingen(self, bingo_id: str, discord_id: str, sinds_iso: str) -> int:
        """Hoeveel screenshots een lid sinds `sinds_iso` in deze bingo instuurde (alle statussen)."""
        res = await (self.db.table("bingo_inzendingen").select("id", count="exact", head=True)
                     .eq("bingo_id", bingo_id).eq("discord_id", discord_id).gte("created_at", sinds_iso)
                     .execute())
        return res.count or 0

    async def inzending(self, inzending_id: str) -> dict[str, Any] | None:
        res = await self.db.table("bingo_inzendingen").select("*").eq("id", inzending_id).limit(1).execute()
        return res.data[0] if res.data else None

    async def bingo_bericht_ids(self, bingo_id: str, sinds: datetime) -> set[str]:
        """Discord-berichten die al verwerkt zijn, ook afgekeurde."""
        res = await (self.db.table("bingo_inzendingen").select("message_id").eq("bingo_id", bingo_id)
                     .gte("created_at", sinds.isoformat()).limit(1000).execute())
        return {str(r["message_id"]) for r in res.data if r.get("message_id")}

    async def ruim_hangende_inzendingen(self, bingo_id: str, voor: datetime) -> int:
        """Bot stopte tijdens het verwerken: staff kijkt ernaar in plaats van dat de screenshot kwijt is."""
        res = await (self.db.table("bingo_inzendingen")
                     .update({"status": "twijfel", "reden": "Verwerken is niet afgerond; staff kijkt ernaar."})
                     .eq("bingo_id", bingo_id).eq("status", "nieuw").lt("created_at", voor.isoformat()).execute())
        return len(res.data or [])

    async def werk_inzending_bij(self, inzending_id: str, velden: dict[str, Any]) -> None:
        await self.db.table("bingo_inzendingen").update(velden).eq("id", inzending_id).execute()

    async def zet_teamleden(self, team_id: str, leden: list[str]) -> None:
        await self.db.table("bingo_teams").update({"leden": leden}).eq("id", team_id).execute()

    async def bingo_teams(self, bingo_id: str) -> list[dict[str, Any]]:
        res = await self.db.table("bingo_teams").select("*").eq("bingo_id", bingo_id).order("naam").execute()
        return res.data

    async def zet_team_kanalen(self, team_id: str, kanalen: dict[str, str]) -> None:
        """Discord-ID's van de teamkanalen, zie services/bingo_kanalen.py."""
        res = await self.db.table("bingo_teams").update({"kanalen": kanalen}).eq("id", team_id).execute()
        if not res.data:  # team intussen weg: de beller ruimt het net gemaakte kanaal op
            raise RuntimeError("het bingoteam bestaat niet meer")

    async def werk_bingo_bij(self, bingo_id: str, velden: dict[str, Any]) -> None:
        await self.db.table("bingos").update(velden).eq("id", bingo_id).execute()

    async def stop_bingo(self, bingo_id: str, nu_iso: str) -> bool:
        """Zet een lopende bingo op afgelopen; de scorebordronde legt daarna de eindstand vast."""
        res = await (self.db.table("bingos")
                     .update({"status": "afgelopen", "geeindigd_op": nu_iso, "uitslag": None, "updated_at": nu_iso})
                     # Alleen als het einde nog steeds voorbij is: staff kan net verlengd hebben.
                     .eq("id", bingo_id).eq("status", "actief").lte("eind_op", nu_iso).execute())
        return bool(res.data)

    async def bingos_zonder_uitslag(self) -> list[dict[str, Any]]:
        """Afgelopen bingo's waarvan de bot de eindstand nog moet vastleggen en het scorebord afsluiten.

        Alleen met `geeindigd_op` (gezet door Stoppen in het dashboard): bingo's van vóór het scorebord
        krijgen zo geen late uitslag in Discord."""
        res = await (self.db.table("bingos").select("*").eq("status", "afgelopen").is_("uitslag", "null")
                     .not_.is_("geeindigd_op", "null")
                     .order("updated_at").limit(5).execute())
        return res.data

    async def afgelopen_bingos(self, aantal: int = 10) -> list[dict[str, Any]]:
        res = await (self.db.table("bingos").select("id,titel,grootte,gestart_op,geeindigd_op,updated_at,uitslag")
                     .eq("status", "afgelopen").order("geeindigd_op", desc=True, nullsfirst=False)
                     .limit(aantal).execute())
        return res.data

    async def zet_bingo_voorstel(self, bingo_id: str, voorstel: str) -> None:
        await (self.db.table("bingos").update({"voorstel": voorstel, "updated_at": _nu_iso()})
               .eq("id", bingo_id).execute())

    async def item_iconen(self, namen: list[str]) -> dict[str, str]:
        """itemnaam (kleine letters) → bestandsnaam van het wiki-icoon, uit de itemcache van het dashboard."""
        uniek = sorted({n for n in namen if n})[:300]
        if not uniek:
            return {}
        try:
            res = await self.db.table("osrs_items").select("naam,icoon").in_("naam", uniek).execute()
        except Exception as fout:  # tabel nog niet gemigreerd: wiki-conventie volstaat
            log.info("Itemcache niet gelezen: %s", type(fout).__name__)
            return {}
        return {str(r["naam"]).lower(): str(r["icoon"]) for r in (res.data or []) if r.get("icoon")}

    async def download_bestand(self, pad: str) -> bytes | None:
        """Bestand uit de privé-bucket `bingo` (bv. het kaartplaatje). None als het niet lukt."""
        try:
            return await self.db.storage.from_("bingo").download(pad)
        except Exception as fout:
            log.warning("Bestand %s niet geladen: %s", pad, type(fout).__name__)
            return None

    async def upload_screenshot(self, pad: str, data: bytes, mime: str) -> bool:
        """Screenshot in de (privé) storage-bucket `bingo`; Discord-links verlopen na een dag."""
        try:
            await self.db.storage.from_("bingo").upload(pad, data, {"content-type": mime, "upsert": "true"})
            return True
        except Exception as fout:
            log.warning("Screenshot niet opgeslagen: %s", type(fout).__name__)
            return False

    # ------------------------------------------------------------------ dashboard: taken en hartslag
    async def hartslag(self, velden: dict[str, Any]) -> None:
        await self.db.table("bot_status").upsert({"id": 1, "laatst_gezien": _nu_iso(), **velden}).execute()

    async def wachtende_opdrachten(self, soort: str | None = None, max_: int = 10) -> list[dict[str, Any]]:
        """Zonder `soort`: alles behalve DM's, die hebben een eigen tempo."""
        vraag = self.db.table("bot_opdrachten").select("*").eq("status", "wachtend")
        vraag = vraag.eq("soort", soort) if soort else vraag.neq("soort", "lid_dm")
        # Ingeplande berichten wachten op hun moment en houden de rij niet op.
        vraag = vraag.or_(f"uitvoeren_vanaf.is.null,uitvoeren_vanaf.lte.{_nu_utc()}")
        res = await vraag.order("created_at").limit(max_).execute()
        return res.data

    async def wis_dm_tekst(self, opdracht_id: int, member_id: str) -> None:
        await self.db.table("bot_opdrachten").update(
            {"payload": {"member_id": member_id}}).eq("id", opdracht_id).execute()

    async def claim_opdracht(self, opdracht_id: int) -> bool:
        """Atomisch: alleen gelukt als de opdracht nog 'wachtend' was."""
        res = await (self.db.table("bot_opdrachten").update({"status": "bezig", "gestart_op": _nu_iso()})
                     .eq("id", opdracht_id).eq("status", "wachtend").execute())
        return bool(res.data)

    async def rond_opdracht_af(self, opdracht_id: int, ok: bool, resultaat: str) -> None:
        await self.db.table("bot_opdrachten").update(
            {"status": "klaar" if ok else "fout", "resultaat": resultaat[:2000], "klaar_op": _nu_iso()}
        ).eq("id", opdracht_id).execute()

    async def herstel_hangende_opdrachten(self) -> None:
        """Na een herstart: opdrachten die op 'bezig' bleven hangen als mislukt markeren."""
        await self.db.table("bot_opdrachten").update(
            {"status": "fout", "resultaat": "Onderbroken door een herstart van de bot.", "klaar_op": _nu_iso()}
        ).eq("status", "bezig").neq("soort", "lid_dm").execute()
        await self.db.table("bot_opdrachten").update(
            {"status": "fout", "resultaat": "Onderbroken door een herstart: de DM is mogelijk al verstuurd.",
             "klaar_op": _nu_iso()}
        ).eq("status", "bezig").eq("soort", "lid_dm").execute()

    # ------------------------------------------------------------------ sync-runs
    async def start_run(self, kind: str) -> int:
        res = await self.db.table("sync_runs").insert({"kind": kind}).execute()
        return res.data[0]["id"]

    async def eind_run(self, run_id: int, ok: bool, details: dict[str, Any]) -> None:
        await self.db.table("sync_runs").update(
            {"finished_at": _nu_iso(), "status": "ok" if ok else "fout", "details": details}
        ).eq("id", run_id).execute()

    # ------------------------------------------------------------------ naamgeschiedenis
    async def sla_naamwijzigingen_op(self, rijen: list[dict[str, Any]]) -> None:
        """Dubbele wijzigingen (zelfde `sleutel`) worden overgeslagen."""
        if rijen:
            await (self.db.table("rsn_historie")
                   .upsert(rijen, on_conflict="sleutel", ignore_duplicates=True).execute())

    # ------------------------------------------------------------------ suggesties voor koppelen
    async def lid_met_accounts(self, member_id: str) -> dict[str, Any] | None:
        res = await self.db.table("members").select("*, member_accounts(*)").eq("id", member_id).limit(1).execute()
        return res.data[0] if res.data else None

    async def discord_leden(self) -> list[dict[str, Any]]:
        rijen: list[dict[str, Any]] = []
        while True:  # Supabase geeft hooguit 1000 rijen per verzoek
            res = await (self.db.table("discord_leden").select("discord_id,naam,weergavenaam,server_sinds")
                         .order("discord_id").range(len(rijen), len(rijen) + 999).execute())
            rijen += res.data
            if len(res.data) < 1000:
                return rijen

    async def zet_discord_leden(self, rijen: list[dict[str, Any]]) -> None:
        for i in range(0, len(rijen), 500):
            await self.db.table("discord_leden").upsert(rijen[i:i + 500]).execute()

    async def verwijder_discord_leden(self, ids: list[str]) -> None:
        for i in range(0, len(ids), 100):
            await self.db.table("discord_leden").delete().in_("discord_id", ids[i:i + 100]).execute()

    async def koppel_voorstellen(self, member_id: str | None = None) -> list[dict[str, Any]]:
        """Suggesties, beste eerst; ook de afgewezen paren (die komen niet terug)."""
        rijen: list[dict[str, Any]] = []
        while True:
            vraag = self.db.table("koppel_voorstellen").select("*")
            if member_id:
                vraag = vraag.eq("member_id", member_id)
            res = await (vraag.order("score", desc=True).order("member_id").order("discord_id")
                         .range(len(rijen), len(rijen) + 999).execute())
            rijen += res.data
            if len(res.data) < 1000:
                return rijen

    async def zet_koppel_voorstellen(self, rijen: list[dict[str, Any]]) -> None:
        """Schrijft alleen score en reden, dus een afwijzing van staff blijft staan."""
        if rijen:
            await self.db.table("koppel_voorstellen").upsert(rijen, on_conflict="member_id,discord_id").execute()

    async def verwijder_afwijzing(self, member_id: str, discord_id: str) -> None:
        await (self.db.table("koppel_voorstellen").delete().eq("member_id", member_id)
               .eq("discord_id", discord_id).execute())

    async def verwijder_koppel_voorstel(self, member_id: str, discord_id: str) -> None:
        await (self.db.table("koppel_voorstellen").delete().eq("member_id", member_id)
               .eq("discord_id", discord_id).is_("afgewezen_op", "null").execute())

    async def wijs_koppel_voorstel_af(self, member_id: str, discord_id: str, door: str) -> None:
        await self.db.table("koppel_voorstellen").upsert(
            {"member_id": member_id, "discord_id": discord_id, "afgewezen_op": _nu_iso(), "afgewezen_door": door},
            on_conflict="member_id,discord_id").execute()

    async def vooraf(self) -> list[dict[str, Any]]:
        """RSN's die staff of het lid zelf vast invulde, terwijl ze nog niet in de clan zitten."""
        return (await self.db.table("koppel_vooraf").select("*").limit(1000).execute()).data

    async def zet_vooraf(self, discord_id: str, rsn: str, rsn_normalized: str, door: str) -> bool:
        """False als deze RSN al bij iemand anders genoteerd staat."""
        bezet = await (self.db.table("koppel_vooraf").select("discord_id").eq("rsn_normalized", rsn_normalized)
                       .neq("discord_id", discord_id).limit(1).execute())
        if bezet.data:
            return False
        try:
            await self.db.table("koppel_vooraf").upsert({"discord_id": discord_id, "rsn": rsn,
                                                         "rsn_normalized": rsn_normalized, "door": door}).execute()
        except APIError as fout:
            if fout.code == "23505":  # iemand anders gaf deze RSN net eerder op
                return False
            raise
        return True

    async def verwijder_vooraf(self, discord_id: str) -> None:
        await self.db.table("koppel_vooraf").delete().eq("discord_id", discord_id).execute()

    async def koppel_meldingen(self) -> list[dict[str, Any]]:
        res = await (self.db.table("koppel_meldingen").select("*")
                     .order("created_at", desc=True).limit(1000).execute())
        return res.data

    async def koppel_melding_op_bericht(self, bericht_id: str) -> dict[str, Any] | None:
        res = await self.db.table("koppel_meldingen").select("*").eq("bericht_id", bericht_id).limit(1).execute()
        return res.data[0] if res.data else None

    async def claim_koppel_melding(self, member_id: str) -> bool:
        """True als dit lid nog geen bericht had."""
        res = await (self.db.table("koppel_meldingen")
                     .upsert({"member_id": member_id}, on_conflict="member_id", ignore_duplicates=True).execute())
        return bool(res.data)

    async def verwijder_koppel_melding(self, member_id: str) -> None:
        await self.db.table("koppel_meldingen").delete().eq("member_id", member_id).execute()

    async def werk_koppel_melding_bij(self, member_id: str, velden: dict[str, Any]) -> None:
        await self.db.table("koppel_meldingen").update(velden).eq("member_id", member_id).execute()

    # ------------------------------------------------------------------ bewaking
    async def vorige_hartslag(self) -> datetime | None:
        res = await self.db.table("bot_status").select("laatst_gezien").eq("id", 1).limit(1).execute()
        return tijd_van(res.data[0]["laatst_gezien"]) if res.data else None

    async def zet_uitval_webhook(self, kanaal_id: str, webhook: str | None, fout: str | None) -> None:
        """Webhook waarmee de database meldt dat de bot weg is (`meld_bot_uitval` in schema.sql)."""
        await self.db.table("bot_uitval").upsert(
            {"id": 1, "kanaal_id": kanaal_id, "webhook": webhook, "fout": fout}).execute()

    async def koppeling_statussen(self) -> list[dict[str, Any]]:
        res = await self.db.table("koppeling_status").select("*").execute()
        return res.data

    async def zet_koppeling_status(self, velden: dict[str, Any]) -> None:
        await self.db.table("koppeling_status").upsert(velden).execute()

    async def dashboard_fouten_sinds(self, sinds: datetime) -> list[dict[str, Any]]:
        res = await (self.db.table("bot_log").select("bericht,created_at")
                     .eq("bron", "dashboard").eq("niveau", "fout").gte("created_at", sinds.isoformat())
                     .order("created_at", desc=True).limit(20).execute())
        return res.data

    # ------------------------------------------------------------------ wheel of pets
    async def wiel_pets(self) -> list[dict[str, Any]]:
        res = await self.db.table("wiel_pets").select("naam,categorie,actief").order("naam").limit(500).execute()
        return res.data

    async def zet_wiel_pet_actief(self, naam: str, actief: bool) -> None:
        await self.db.table("wiel_pets").update({"actief": actief}).eq("naam", naam).execute()

    async def voeg_wiel_pets_toe(self, rijen: list[dict[str, Any]]) -> None:
        """Alleen nieuwe namen; wat staff aanpaste blijft staan."""
        if rijen:
            await (self.db.table("wiel_pets")
                   .upsert(rijen, on_conflict="naam", ignore_duplicates=True).execute())

    async def wiel_open_rondes(self) -> list[dict[str, Any]]:
        res = await self.db.table("wiel_rondes").select("*").is_("geeindigd_op", "null").execute()
        return res.data

    async def wiel_ronde(self, ronde_id: str) -> dict[str, Any] | None:
        res = await self.db.table("wiel_rondes").select("*").eq("id", ronde_id).limit(1).execute()
        return res.data[0] if res.data else None

    async def wiel_vorige_rondes(self, categorie: str, behalve: str) -> list[dict[str, Any]]:
        """De laatste afgesloten rondes van dit wiel, voor het opruimen van oude wielberichten."""
        res = await (self.db.table("wiel_rondes").select("id,intro").eq("categorie", categorie)
                     .neq("id", behalve).not_.is_("geeindigd_op", "null")
                     .order("gestart_op", desc=True).limit(10).execute())
        return res.data

    async def wiel_vorige_pets(self, categorie: str, hoeveel: int) -> list[str]:
        res = await (self.db.table("wiel_rondes").select("pet").eq("categorie", categorie)
                     .order("gestart_op", desc=True).limit(hoeveel).execute())
        return [r["pet"] for r in res.data]

    async def wiel_nieuwe_ronde(self, categorie: str, pet: str, aanleiding: str, door: str | None,
                                gemeld: bool = False, intro: str | None = None, winnaar: str | None = None,
                                prijs: str | None = None) -> None:
        """Sluit de open ronde en zet de nieuwe pet erop, in één transactie (`wiel_wissel`)."""
        await self.db.rpc("wiel_wissel", {
            "p_categorie": categorie, "p_pet": pet, "p_aanleiding": aanleiding, "p_door": door,
            "p_gemeld": gemeld, "p_intro": intro, "p_winnaar": winnaar, "p_prijs": prijs}).execute()

    async def wiel_ongemelde_rondes(self) -> list[dict[str, Any]]:
        res = await (self.db.table("wiel_rondes").select("*").eq("gemeld", False)
                     .is_("geeindigd_op", "null").order("gestart_op").execute())
        return res.data

    async def wiel_ronde_bericht(self, ronde_id: str) -> dict[str, Any] | None:
        return await self.wiel_bericht(f"wiel:ronde:{ronde_id}")

    async def wiel_bericht(self, sleutel: str) -> dict[str, Any] | None:
        res = await (self.db.table("announcements_log").select("channel_id,message_id")
                     .eq("dedupe_key", sleutel).not_.is_("message_id", "null").limit(1).execute())
        return res.data[0] if res.data else None

    async def wiel_laatste_bericht_id(self, kanaal_id: str) -> int:
        """Het nieuwste wiel-, winnaars- of uitbetaalbericht in dit kanaal (0 = geen)."""
        res = await (self.db.table("announcements_log").select("message_id")
                     .in_("kind", ["wiel_ronde", "wiel_winst", "wiel_uitbetaal"]).eq("channel_id", kanaal_id)
                     .not_.is_("message_id", "null").order("created_at", desc=True).limit(1).execute())
        return int(res.data[0]["message_id"]) if res.data else 0

    async def werk_wiel_ronde_bij(self, ronde_id: str, velden: dict[str, Any]) -> None:
        await self.db.table("wiel_rondes").update(velden).eq("id", ronde_id).execute()

    async def maak_wiel_inzending(self, velden: dict[str, Any]) -> dict[str, Any] | None:
        """None als dit lid deze screenshot al eens heeft ingeleverd."""
        res = await (self.db.table("wiel_inzendingen")
                     .upsert(velden, on_conflict="discord_id,hash", ignore_duplicates=True).execute())
        return res.data[0] if res.data else None

    async def wiel_inzending(self, inzending_id: str) -> dict[str, Any] | None:
        res = await self.db.table("wiel_inzendingen").select("*").eq("id", inzending_id).limit(1).execute()
        return res.data[0] if res.data else None

    async def werk_wiel_inzending_bij(self, inzending_id: str, velden: dict[str, Any],
                                      alleen_status: Sequence[str] = ()) -> bool:
        """Met `alleen_status` alleen als de inzending nog zo staat (twee staffleden tegelijk)."""
        q = self.db.table("wiel_inzendingen").update(velden).eq("id", inzending_id)
        if alleen_status:
            q = q.in_("status", list(alleen_status))
        res = await q.execute()
        return bool(res.data)

    async def wiel_te_verwerken(self) -> list[dict[str, Any]]:
        """Goedgekeurde inzendingen die nog niet als winst zijn geteld, oudste eerst."""
        res = await (self.db.table("wiel_inzendingen").select("*").eq("status", "goedgekeurd")
                     .is_("gewonnen_op", "null").order("created_at").limit(50).execute())
        return res.data

    async def wiel_open_inzendingen(self) -> list[dict[str, Any]]:
        res = await (self.db.table("wiel_inzendingen").select("id,ronde_id,status,created_at,ai")
                     .in_("status", ["nieuw", "twijfel"]).limit(500).execute())
        return res.data

    async def wiel_laatste_winnaars(self) -> dict[str, str]:
        """Categorie -> Discord-id van wie daar het laatst won."""
        rondes = await (self.db.table("wiel_rondes").select("categorie,winnaar_inzending")
                        .not_.is_("winnaar_inzending", "null").order("geeindigd_op", desc=True).limit(100).execute())
        per: dict[str, str] = {}
        for r in rondes.data:
            per.setdefault(r["categorie"], r["winnaar_inzending"])
        if not per:
            return {}
        res = await (self.db.table("wiel_inzendingen").select("id,discord_id")
                     .in_("id", list(per.values())).execute())
        wie = {r["id"]: str(r["discord_id"]) for r in res.data}
        return {c: wie[i] for c, i in per.items() if i in wie}

    async def wiel_uitbetaalde_berichten(self) -> list[dict[str, Any]]:
        """Uitbetaalberichten die er nog staan terwijl de prijs al is uitgekeerd."""
        res = await (self.db.table("announcements_log").select("dedupe_key,channel_id,message_id")
                     .eq("kind", "wiel_uitbetaal").not_.is_("message_id", "null")
                     .order("created_at", desc=True).limit(50).execute())
        if not res.data:
            return []
        # dedupe_key: wiel:uitbetaal:<inzending>[:volgnummer]
        ids = list({m["dedupe_key"].split(":")[2] for m in res.data})
        klaar = await (self.db.table("wiel_inzendingen").select("id")
                       .in_("id", ids).eq("prijs_uitgekeerd", True).execute())
        uit = {str(r["id"]) for r in klaar.data}
        return [m for m in res.data if m["dedupe_key"].split(":")[2] in uit]

    async def wiel_winsten(self) -> list[dict[str, Any]]:
        res = await (self.db.table("wiel_inzendingen")
                     .select("member_id,discord_id,naam,rsn,pet,gewonnen_op").not_.is_("gewonnen_op", "null")
                     .order("gewonnen_op").limit(5000).execute())
        return res.data

    async def wiel_ongemelde_besluiten(self) -> list[dict[str, Any]]:
        """Door het dashboard beoordeeld: de reactie in Discord moet nog aangepast."""
        res = await (self.db.table("wiel_inzendingen").select("id,status,reden,channel_id,message_id")
                     .eq("gemeld", False).limit(50).execute())
        return res.data

    async def wiel_ruim_hangende_op(self, voor: str) -> None:
        """Na een herstart tijdens het verwerken: 'nieuw' wordt 'twijfel', zodat staff kijkt."""
        await (self.db.table("wiel_inzendingen")
               .update({"status": "twijfel", "reden": "Verwerken is niet afgerond; staff kijkt ernaar."})
               .eq("status", "nieuw").lt("created_at", voor).execute())

    async def wiel_hash_bij_ander(self, hash_: str, discord_id: str) -> bool:
        res = await (self.db.table("wiel_inzendingen").select("id").eq("hash", hash_)
                     .neq("discord_id", discord_id).neq("status", "afgekeurd").limit(1).execute())
        return bool(res.data)

    async def wiel_aantal_sinds(self, discord_id: str, sinds: str) -> int:
        res = await (self.db.table("wiel_inzendingen").select("id").eq("discord_id", discord_id)
                     .gte("created_at", sinds).limit(100).execute())
        return len(res.data)

    # ------------------------------------------------------------------ clanpot
    async def maak_clanpot_mutatie(self, velden: dict[str, Any]) -> dict[str, Any] | None:
        """None als deze screenshot van dit bericht al is ingelezen."""
        res = await (self.db.table("clanpot_mutaties")
                     .upsert(velden, on_conflict="message_id,hash", ignore_duplicates=True).execute())
        return res.data[0] if res.data else None

    async def werk_clanpot_bij(self, mutatie_id: str, velden: dict[str, Any]) -> None:
        await self.db.table("clanpot_mutaties").update(velden).eq("id", mutatie_id).execute()

    async def meld_clanpot_donaties(self, ids: Sequence[str], gemeld_op: str) -> None:
        """Deze donaties hebben in een bericht gestaan en komen niet nog eens terug."""
        for i in range(0, len(ids), 100):  # de ids gaan mee in de URL
            await (self.db.table("clanpot_mutaties").update({"gemeld_op": gemeld_op})
                   .in_("id", list(ids[i:i + 100])).execute())

    async def clanpot_te_melden(self, vanaf_iso: str) -> list[dict[str, Any]]:
        """Donaties en uitkeringen die nog in geen bericht hebben gestaan."""
        res = await (self.db.table("clanpot_mutaties").select("id,soort,bedrag,wie,reden,created_at")
                     .eq("status", "geteld").in_("soort", ["donatie", "uitkering"]).is_("gemeld_op", "null")
                     .gte("created_at", vanaf_iso).order("created_at").limit(100).execute())
        return res.data

    async def clanpot_laatste_donaties(self, aantal: int = 5) -> list[dict[str, Any]]:
        res = await (self.db.table("clanpot_mutaties").select("wie,bedrag,created_at").eq("soort", "donatie")
                     .eq("status", "geteld").order("created_at", desc=True).limit(aantal).execute())
        return res.data

    async def clanpot_stand(self) -> int:
        res = await self.db.table("clanpot_stand").select("stand").limit(1).execute()
        return int(res.data[0]["stand"])

    async def clanpot_hash_bekend(self, hash_: str, eigen_id: str) -> bool:
        res = await (self.db.table("clanpot_mutaties").select("id").eq("hash", hash_).neq("id", eigen_id)
                     .in_("status", ["geteld", "twijfel"]).limit(1).execute())
        return bool(res.data)

    async def clanpot_recente_donaties(self, sinds_iso: str) -> list[int]:
        res = await (self.db.table("clanpot_mutaties").select("bedrag").eq("soort", "donatie")
                     .eq("status", "geteld").gte("created_at", sinds_iso).execute())
        return [int(r["bedrag"]) for r in res.data]

    async def clanpot_donaties_van(self, bedrag: int, sinds_iso: str) -> list[dict[str, Any]]:
        """Donaties met dit bedrag, ook genegeerde kopieën (tegen dubbeltellen)."""
        res = await (self.db.table("clanpot_mutaties").select("id,hash,created_at,status,wie,ai").eq("soort", "donatie")
                     .eq("bedrag", bedrag)
                     .gte("created_at", sinds_iso).limit(50).execute())
        return res.data

    async def clanpot_tijden_van(self, hash_: str, sinds_iso: str) -> list[str]:
        res = await (self.db.table("clanpot_mutaties").select("created_at").eq("hash", hash_)
                     .gte("created_at", sinds_iso).limit(20).execute())
        return [r["created_at"] for r in res.data]

    async def maak_clanpot_verschuiving(self, rijen: list[dict[str, Any]]) -> None:
        """Beide kanten in één keer, zodat de stand nooit half is bijgewerkt."""
        await (self.db.table("clanpot_mutaties")
               .upsert(rijen, on_conflict="message_id,hash", ignore_duplicates=True).execute())

    async def clanpot_aantal_sinds(self, discord_id: str, sinds_iso: str) -> int:
        res = await (self.db.table("clanpot_mutaties").select("id").eq("discord_id", discord_id)
                     .gte("created_at", sinds_iso).limit(100).execute())
        return len(res.data)

    async def clanpot_ingelezen(self, bericht_ids: Sequence[str]) -> set[str]:
        res = await (self.db.table("clanpot_mutaties").select("message_id")
                     .in_("message_id", list(bericht_ids)).execute())
        return {r["message_id"] for r in res.data}

    async def clanpot_statussen(self, bericht_id: str) -> set[str]:
        res = await self.db.table("clanpot_mutaties").select("status").eq("message_id", bericht_id).execute()
        return {r["status"] for r in res.data}

    async def clanpot_open_reacties(self) -> list[dict[str, Any]]:
        res = await (self.db.table("clanpot_mutaties").select("id,status,channel_id,message_id")
                     .eq("reactie_open", True).limit(50).execute())
        return res.data

    async def clanpot_ruim_hangende_op(self, voor_iso: str) -> None:
        """Herstart midden in het verwerken: niet op 'nieuw' laten staan."""
        await (self.db.table("clanpot_mutaties")
               .update({"status": "twijfel", "reden": "Verwerken onderbroken; kijk de screenshot na."})
               .eq("status", "nieuw").lt("created_at", voor_iso).execute())
