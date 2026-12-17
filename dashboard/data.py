"""Alle database-toegang van het dashboard (sync Supabase-client, service-role).

Het dashboard en de bot praten alleen via Supabase met elkaar:
- instellingen en teksten schrijft het dashboard weg; de bot leest ze bij elke actie opnieuw;
- nieuwe events krijgen `bron = 'dashboard'`; de bot kondigt ze binnen een minuut aan;
- annuleren zet de status op `annuleren`; de bot ruimt het Discord-agenda-item op.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

from supabase import Client, create_client

from src.services.leaderboard import Winnaar
from src.services.rank_engine import LidRankInvoer, RankTier


def _tijd(waarde: Any) -> datetime:
    return datetime.fromisoformat(str(waarde).replace("Z", "+00:00"))


def primaire_rsn(lid: dict[str, Any]) -> str | None:
    accounts = lid.get("member_accounts") or []
    primair = next((a for a in accounts if a.get("is_primary")), accounts[0] if accounts else None)
    return primair["rsn"] if primair else None


class DashboardRepo:
    def __init__(self, client: Client) -> None:
        self.db = client

    @classmethod
    def verbind(cls, url: str, service_key: str) -> "DashboardRepo":
        return cls(create_client(url, service_key))

    # ------------------------------------------------------------------ instellingen
    def instellingen(self) -> dict[str, Any]:
        res = self.db.table("bot_settings").select("key,value").execute()
        return {r["key"]: r["value"] for r in res.data}

    def zet_instellingen(self, waarden: dict[str, Any]) -> None:
        if waarden:
            self.db.table("bot_settings").upsert([{"key": k, "value": v} for k, v in waarden.items()]).execute()

    # ------------------------------------------------------------------ teksten
    def teksten(self) -> dict[str, dict[str, Any]]:
        res = self.db.table("bot_texts").select("key,inhoud,updated_by,updated_at").execute()
        return {r["key"]: r for r in res.data}

    def zet_tekst(self, key: str, inhoud: str, door: str) -> None:
        self.db.table("bot_texts").upsert({"key": key, "inhoud": inhoud, "updated_by": door}).execute()

    def verwijder_tekst(self, key: str) -> None:
        """Terug naar de ingebouwde standaardtekst."""
        self.db.table("bot_texts").delete().eq("key", key).execute()

    # ------------------------------------------------------------------ events
    def events(self, limiet: int = 100) -> list[dict[str, Any]]:
        res = self.db.table("events").select("*").order("starts_at", desc=True).limit(limiet).execute()
        return res.data

    def maak_event(self, velden: dict[str, Any]) -> dict[str, Any]:
        return self.db.table("events").insert(velden).execute().data[0]

    def vraag_annulering(self, event_id: str) -> bool:
        """Zet een gepland/lopend event op 'annuleren'; de bot voert het uit."""
        res = (self.db.table("events").update({"status": "annuleren"})
               .eq("id", event_id).in_("status", ["gepland", "actief"]).execute())
        return bool(res.data)

    def winnaars(self) -> list[Winnaar]:
        res = self.db.table("event_winners").select("positie,rsn,gained,events(type,title,metric,ends_at)").execute()
        return [
            Winnaar(r["events"]["type"], r["events"]["title"], r["events"]["metric"],
                    _tijd(r["events"]["ends_at"]), r["positie"], r["rsn"], r["gained"])
            for r in res.data if r.get("events")
        ]

    # ------------------------------------------------------------------ logboek
    def logboek(self, limiet: int = 200, niveaus: list[str] | None = None) -> list[dict[str, Any]]:
        q = self.db.table("bot_log").select("*").order("created_at", desc=True).limit(limiet)
        if niveaus:
            q = q.in_("niveau", niveaus)
        return q.execute().data

    def schrijf_log(self, bericht: str, niveau: str = "info") -> None:
        self.db.table("bot_log").insert({"bericht": bericht[:2000], "niveau": niveau, "bron": "dashboard"}).execute()

    # ------------------------------------------------------------------ leden en ranks
    def leden(self) -> list[dict[str, Any]]:
        res = self.db.table("members").select(
            "id,discord_id,status,current_rank,joined_clan_at,manual_override,member_accounts(rsn,is_primary)"
        ).execute()
        return res.data

    def rank_tiers(self) -> list[RankTier]:
        res = self.db.table("rank_tiers").select("*").order("sort_order").execute()
        return [RankTier(r["name"], r["sort_order"], r["min_days"], r["is_auto"], r["is_endpoint"],
                         r["discord_role_id"]) for r in res.data]

    def werk_rank_bij(self, naam: str, velden: dict[str, Any]) -> None:
        self.db.table("rank_tiers").update(velden).eq("name", naam).execute()

    def recente_rankups(self, dagen: int = 30) -> list[dict[str, Any]]:
        vanaf = (datetime.now(timezone.utc) - timedelta(days=dagen)).isoformat()
        res = (self.db.table("rank_history")
               .select("from_rank,to_rank,source,changed_at,members(member_accounts(rsn,is_primary))")
               .neq("source", "import").gte("changed_at", vanaf)
               .order("changed_at", desc=True).limit(100).execute())
        return [{"rsn": primaire_rsn(r.get("members") or {}), **{k: r[k] for k in
                 ("from_rank", "to_rank", "source", "changed_at")}} for r in res.data]

    def recente_meldingen(self, limiet: int = 50) -> list[dict[str, Any]]:
        res = (self.db.table("announcements_log").select("kind,dedupe_key,payload,posted,created_at")
               .eq("posted", True).order("created_at", desc=True).limit(limiet).execute())
        return res.data

    def sync_runs(self, limiet: int = 20) -> list[dict[str, Any]]:
        res = self.db.table("sync_runs").select("*").order("started_at", desc=True).limit(limiet).execute()
        return res.data


def lid_invoer(lid: dict[str, Any]) -> LidRankInvoer:
    joined = lid.get("joined_clan_at")
    return LidRankInvoer(
        member_id=lid["id"], current_rank=lid.get("current_rank"),
        joined_clan_at=date.fromisoformat(joined[:10]) if joined else None,
        status=lid.get("status", "actief"), manual_override=bool(lid.get("manual_override")),
    )

