"""Configuratie van het dashboard uit de omgeving. Secrets worden nooit getoond of gelogd."""

from __future__ import annotations

import os
from dataclasses import dataclass

from dotenv import load_dotenv


class DashboardConfigFout(RuntimeError):
    pass


@dataclass(frozen=True)
class DashboardConfig:
    supabase_url: str
    supabase_service_key: str   # alleen server-side; komt nooit in de browser
    supabase_anon_key: str      # alleen voor inloggen via Supabase Auth
    beheerders: frozenset[str]  # e-mailadressen die mogen inloggen


def parse_beheerders(tekst: str | None) -> frozenset[str]:
    return frozenset(e.strip().lower() for e in (tekst or "").split(",") if e.strip())


def laad_dashboard_config() -> DashboardConfig:
    load_dotenv()
    vereist = ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "SUPABASE_ANON_KEY", "DASHBOARD_ADMIN_EMAILS")
    ontbrekend = [k for k in vereist if not os.getenv(k, "").strip()]
    if ontbrekend:
        raise DashboardConfigFout(f"Ontbrekende omgevingsvariabelen: {', '.join(ontbrekend)} (zie .env.example)")
    return DashboardConfig(
        supabase_url=os.environ["SUPABASE_URL"].strip(),
        supabase_service_key=os.environ["SUPABASE_SERVICE_KEY"].strip(),
        supabase_anon_key=os.environ["SUPABASE_ANON_KEY"].strip(),
        beheerders=parse_beheerders(os.environ["DASHBOARD_ADMIN_EMAILS"]),
    )
