"""Inloggen op het dashboard via Supabase Auth, alleen voor e-mailadressen op de beheerderslijst.

- Wachtwoorden gaan rechtstreeks naar Supabase Auth; het dashboard bewaart ze niet.
- Na een geslaagde login moet het adres ook in DASHBOARD_ADMIN_EMAILS staan
  (de database bevat ook accounts van andere apps; die komen er niet in).
- Te veel mislukte pogingen achter elkaar blokkeren het inlogformulier even.
"""

from __future__ import annotations

import time
from collections import deque
from dataclasses import dataclass, field

import streamlit as st
from supabase import create_client

from dashboard.config import DashboardConfig

MAX_POGINGEN = 5
VENSTER_SEC = 10 * 60
BLOKKADE_SEC = 5 * 60


@dataclass
class Pogingen:
    """Mislukte pogingen over alle sessies heen (één proces = één dashboard)."""
    momenten: deque[float] = field(default_factory=deque)
    geblokkeerd_tot: float = 0.0

    def geblokkeerd(self, nu: float) -> bool:
        return nu < self.geblokkeerd_tot

    def mislukt(self, nu: float) -> None:
        self.momenten.append(nu)
        while self.momenten and nu - self.momenten[0] > VENSTER_SEC:
            self.momenten.popleft()
        if len(self.momenten) >= MAX_POGINGEN:
            self.geblokkeerd_tot = nu + BLOKKADE_SEC
            self.momenten.clear()


@st.cache_resource
def _pogingen() -> Pogingen:
    return Pogingen()


def huidige_gebruiker() -> str | None:
    return st.session_state.get("gebruiker")


def log_uit() -> None:
    st.session_state.pop("gebruiker", None)


def _controleer(config: DashboardConfig, email: str, wachtwoord: str) -> bool:
    if email not in config.beheerders:
        return False
    try:
        auth = create_client(config.supabase_url, config.supabase_anon_key).auth
        res = auth.sign_in_with_password({"email": email, "password": wachtwoord})
        ok = bool(res.user and (res.user.email or "").lower() == email)
        auth.sign_out()  # we bewaren geen Supabase-sessie; alleen de Streamlit-sessie telt
        return ok
    except Exception:
        return False


def inlogscherm(config: DashboardConfig) -> None:
    """Toont het inlogformulier en zet `gebruiker` in de sessie bij succes."""
    st.title("🛡️ VvV-bot beheer")
    pogingen = _pogingen()
    if pogingen.geblokkeerd(time.time()):
        st.error("Te veel mislukte pogingen. Probeer het over een paar minuten opnieuw.")
        return
    with st.form("inloggen"):
        email = st.text_input("E-mailadres").strip().lower()
        wachtwoord = st.text_input("Wachtwoord", type="password")
        if st.form_submit_button("Inloggen", type="primary"):
            if email and wachtwoord and _controleer(config, email, wachtwoord):
                st.session_state["gebruiker"] = email
                st.rerun()
            pogingen.mislukt(time.time())
            # Zelfde melding voor elk soort fout: verraad niet welke adressen bestaan.
            st.error("Inloggen mislukt. Controleer je e-mailadres en wachtwoord.")
