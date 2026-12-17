"""Winnaars: hall of fame en volledige geschiedenis van BOTW/SOTW."""

from __future__ import annotations

import pandas as pd
import streamlit as st

from dashboard.gedeeld import lokaal, repo
from src.services.event_engine import formatteer_getal
from src.services.leaderboard import hall_of_fame
from src.services.osrs import metric_label


def toon() -> None:
    st.title("🏆 Winnaars")
    soort = st.radio("Toon", ["Alles", "BOTW", "SOTW"], horizontal=True)
    alle = repo().winnaars()
    winnaars = [w for w in alle if soort == "Alles" or w.event_type == soort]
    if not winnaars:
        st.info("Nog geen afgelopen events met winnaars.")
        return

    links, rechts = st.columns([1, 2])
    with links:
        st.subheader("Hall of fame")
        st.dataframe(pd.DataFrame([{"#": r.positie, "RSN": r.rsn, "Winsten": r.winsten, "Podiums": r.podiums}
                                   for r in hall_of_fame(winnaars, top=50)]), hide_index=True, width="stretch")
    with rechts:
        st.subheader("Geschiedenis")
        winnaars.sort(key=lambda w: (w.geeindigd_op, -w.positie), reverse=True)
        st.dataframe(pd.DataFrame([{
            "Einde": lokaal(w.geeindigd_op, "%d-%m-%Y"), "Soort": w.event_type, "Event": w.event_titel,
            "Doel": metric_label(w.metric), "Plek": {1: "🥇", 2: "🥈", 3: "🥉"}.get(w.positie, w.positie),
            "RSN": w.rsn, "Score": formatteer_getal(w.gained),
        } for w in winnaars]), hide_index=True, width="stretch")
