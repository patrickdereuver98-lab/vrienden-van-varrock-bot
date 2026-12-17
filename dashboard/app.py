"""VvV-bot beheerdashboard. Start: `streamlit run dashboard/app.py`.

Alleen ingelogde beheerders zien iets; alle andere pagina's worden pas na de
login geregistreerd.
"""

from __future__ import annotations

import sys
from pathlib import Path

# Maak `src` en `dashboard` importeerbaar, ook als Streamlit vanuit een andere map start.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import streamlit as st  # noqa: E402

from dashboard.auth import huidige_gebruiker, inlogscherm, log_uit  # noqa: E402
from dashboard.config import DashboardConfigFout  # noqa: E402
from dashboard.gedeeld import config  # noqa: E402
from dashboard.paginas import events, instellingen, logboek, overzicht, teksten, winnaars  # noqa: E402

st.set_page_config(page_title="VvV-bot beheer", page_icon="🛡️", layout="wide")

try:
    cfg = config()
except DashboardConfigFout as fout:
    st.error(str(fout))
    st.stop()

if not huidige_gebruiker():
    inlogscherm(cfg)
    st.stop()

with st.sidebar:
    st.caption(f"Ingelogd als **{huidige_gebruiker()}**")
    if st.button("Uitloggen"):
        log_uit()
        st.rerun()

st.navigation([
    st.Page(overzicht.toon, title="Overzicht", icon="📊", url_path="overzicht", default=True),
    st.Page(events.toon, title="Events", icon="📅", url_path="events"),
    st.Page(winnaars.toon, title="Winnaars", icon="🏆", url_path="winnaars"),
    st.Page(teksten.toon, title="Teksten", icon="✏️", url_path="teksten"),
    st.Page(instellingen.toon, title="Instellingen", icon="⚙️", url_path="instellingen"),
    st.Page(logboek.toon, title="Logboek", icon="📜", url_path="logboek"),
]).run()
