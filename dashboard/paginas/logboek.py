"""Logboek: wat deden de bot en het dashboard?"""

from __future__ import annotations

import pandas as pd
import streamlit as st

from dashboard.gedeeld import lokaal, repo

NIVEAUS = {"info": "ℹ️ info", "waarschuwing": "⚠️ waarschuwing", "fout": "❌ fout"}


def toon() -> None:
    st.title("📜 Logboek")
    k1, k2, k3 = st.columns([2, 2, 1])
    niveaus = k1.multiselect("Niveau", list(NIVEAUS), default=list(NIVEAUS), format_func=NIVEAUS.get)
    zoek = k2.text_input("Zoeken").strip().lower()
    aantal = k3.number_input("Aantal regels", 50, 2000, 200, step=50)
    regels = repo().logboek(int(aantal), niveaus or None)
    if zoek:
        regels = [r for r in regels if zoek in r["bericht"].lower()]
    if not regels:
        st.caption("Geen regels gevonden.")
        return
    st.dataframe(pd.DataFrame([{
        "Wanneer": lokaal(r["created_at"], "%d-%m-%Y %H:%M:%S"), "Niveau": NIVEAUS.get(r["niveau"], r["niveau"]),
        "Bron": r["bron"], "Bericht": r["bericht"],
    } for r in regels]), hide_index=True, width="stretch", height=600)
