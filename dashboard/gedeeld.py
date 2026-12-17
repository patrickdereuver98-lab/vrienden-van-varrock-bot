"""Gedeelde hulpmiddelen voor de dashboardpagina's."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

import streamlit as st

from dashboard.config import DashboardConfig, laad_dashboard_config
from dashboard.data import DashboardRepo

TZ = ZoneInfo("Europe/Amsterdam")


@st.cache_resource
def config() -> DashboardConfig:
    return laad_dashboard_config()


@st.cache_resource
def repo() -> DashboardRepo:
    c = config()
    return DashboardRepo.verbind(c.supabase_url, c.supabase_service_key)


def gebruiker() -> str:
    return st.session_state.get("gebruiker", "onbekend")


def lokaal(waarde: str | datetime | None, formaat: str = "%d-%m-%Y %H:%M") -> str:
    """ISO-tijd uit de database als Nederlandse tijd."""
    if not waarde:
        return "—"
    moment = waarde if isinstance(waarde, datetime) else datetime.fromisoformat(str(waarde).replace("Z", "+00:00"))
    return moment.astimezone(TZ).strftime(formaat)


def log_actie(bericht: str) -> None:
    """Leg een dashboardactie vast in het logboek, met wie het deed."""
    repo().schrijf_log(f"{bericht} (door {gebruiker()})")


def flash(bericht: str) -> None:
    """Bewaar een succesmelding voor na een `st.rerun()`."""
    st.session_state["flash"] = bericht


def toon_flash() -> None:
    if bericht := st.session_state.pop("flash", None):
        st.success(bericht)
