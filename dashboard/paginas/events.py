"""Events: BOTW/SOTW plannen en annuleren. De bot zet ze binnen een minuut in Discord."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

import pandas as pd
import streamlit as st

from dashboard.gedeeld import TZ, flash, gebruiker, log_actie, lokaal, repo, toon_flash
from src.services.event_engine import EventFout, valideer_event
from src.services.osrs import BOSSES, SKILLS, metric_label

STATUS_LABELS = {
    "gepland": "🗓️ gepland", "actief": "▶️ loopt", "afgelopen": "✅ afgelopen",
    "annuleren": "⏳ wordt geannuleerd", "geannuleerd": "❌ geannuleerd",
}


def _naar_utc(dag: date, tijd: time) -> datetime:
    return datetime.combine(dag, tijd, tzinfo=TZ).astimezone(timezone.utc)


def _nieuw_event() -> None:
    st.subheader("Nieuw event")
    # Buiten het formulier, zodat de lijst met doelen meteen wisselt bij een ander type.
    soort = st.radio("Soort", ["BOTW", "SOTW"], horizontal=True,
                     format_func=lambda s: "Boss of the Week" if s == "BOTW" else "Skill of the Week")
    opties = BOSSES if soort == "BOTW" else SKILLS
    with st.form("nieuw_event", clear_on_submit=True):
        titel = st.text_input("Titel", max_chars=90, placeholder="bv. Zulrah-week")
        doel = st.selectbox("Boss" if soort == "BOTW" else "Skill", opties, format_func=metric_label)
        morgen = datetime.now(TZ).date() + timedelta(days=1)
        k1, k2 = st.columns(2)
        start_dag = k1.date_input("Startdatum", morgen, format="DD-MM-YYYY")
        start_tijd = k2.time_input("Starttijd (NL)", time(20, 0), step=timedelta(minutes=15))
        k3, k4 = st.columns(2)
        eind_dag = k3.date_input("Einddatum", morgen + timedelta(days=7), format="DD-MM-YYYY")
        eind_tijd = k4.time_input("Eindtijd (NL)", time(20, 0), step=timedelta(minutes=15))
        if not st.form_submit_button("Event aanmaken", type="primary"):
            return

    titel = titel.strip()
    starts_at, ends_at = _naar_utc(start_dag, start_tijd), _naar_utc(eind_dag, eind_tijd)
    nu = datetime.now(timezone.utc)
    try:
        if not titel:
            raise EventFout("Geef het event een titel.")
        valideer_event(soort, doel, starts_at, ends_at, nu)
    except EventFout as fout:
        st.error(str(fout))
        return
    repo().maak_event({
        "type": soort, "title": titel, "metric": doel,
        "starts_at": starts_at.isoformat(), "ends_at": ends_at.isoformat(),
        "status": "actief" if starts_at <= nu else "gepland",
        "created_by": f"dashboard:{gebruiker()}", "bron": "dashboard",
    })
    log_actie(f"Event aangemaakt: [{soort}] {titel} ({metric_label(doel)})")
    st.success(f"**{titel}** staat klaar. De bot kondigt het binnen een minuut aan en zet het in de Discord-agenda.")


def _lijst() -> None:
    st.subheader("Alle events")
    events = repo().events(100)
    if not events:
        st.caption("Nog geen events.")
        return
    st.dataframe(pd.DataFrame([{
        "Soort": e["type"], "Titel": e["title"], "Doel": metric_label(e["metric"]),
        "Start": lokaal(e["starts_at"]), "Einde": lokaal(e["ends_at"]),
        "Status": STATUS_LABELS.get(e["status"], e["status"]),
        "In Discord": "✅" if e.get("announce_message_id") else "—",
        "Via": e.get("bron", "discord"),
    } for e in events]), hide_index=True, width="stretch")

    te_annuleren = [e for e in events if e["status"] in ("gepland", "actief")]
    if not te_annuleren:
        return
    with st.expander("Event annuleren"):
        keuze = st.selectbox("Welk event?", te_annuleren,
                             format_func=lambda e: f"[{e['type']}] {e['title']} ({lokaal(e['starts_at'])})")
        bevestigd = st.checkbox("Ja, annuleer dit event. De bot haalt het uit de Discord-agenda en meldt het in #events.")
        if st.button("Annuleren", disabled=not bevestigd):
            if repo().vraag_annulering(keuze["id"]):
                log_actie(f"Event geannuleerd: [{keuze['type']}] {keuze['title']}")
                flash("Annulering doorgegeven aan de bot.")
                st.rerun()
            else:
                st.warning("Dit event is intussen al afgelopen of geannuleerd.")


def toon() -> None:
    st.title("📅 Events")
    toon_flash()
    if not repo().instellingen().get("feature_events", True):
        st.warning("BOTW/SOTW-meldingen staan uit bij Instellingen. Nieuwe events worden pas aangekondigd "
                   "als je ze weer aanzet.")
    _nieuw_event()
    st.divider()
    _lijst()
