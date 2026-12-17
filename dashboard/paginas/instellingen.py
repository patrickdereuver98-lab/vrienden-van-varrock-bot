"""Instellingen: functies aan/uit, testmodus, kanalen, tijden en de rank-ladder."""

from __future__ import annotations

import pandas as pd
import streamlit as st

from dashboard.gedeeld import flash, log_actie, repo, toon_flash
from src.services.event_engine import EventFout, parse_uur_minuut
from src.services.instellingen import FEATURES, KANAAL_SOORTEN, parse_discord_id

KANAAL_LABELS = {
    "gz": "#gz (99's en max)", "events": "#events", "ranks": "#ranks (rank-ups voor staff)",
    "welkom": "#welkom (als DM's dicht staan)", "bot_logs": "#bot-logs", "test": "#test (testmodus)",
}


def _functies(inst: dict) -> None:
    st.subheader("Functies")
    with st.form("functies"):
        test = st.toggle("🧪 Testmodus", bool(inst.get("test_mode", True)),
                         help="Aan: alles naar het testkanaal, geen DM's aan nieuwe leden, geen rolwijzigingen.")
        nieuw = {f"feature_{k}": st.toggle(label, bool(inst.get(f"feature_{k}", True)))
                 for k, label in FEATURES.items()}
        if st.form_submit_button("Opslaan", type="primary"):
            nieuw["test_mode"] = test
            gewijzigd = {k: v for k, v in nieuw.items() if inst.get(k, True) != v}
            repo().zet_instellingen(gewijzigd)
            if gewijzigd:
                log_actie("Functies gewijzigd: " + ", ".join(f"{k}={'aan' if v else 'uit'}" for k, v in gewijzigd.items()))
            flash("Functies opgeslagen.")
            st.rerun()


def _kanalen_en_tijden(inst: dict) -> None:
    st.subheader("Kanalen en tijden")
    st.caption("Kanaal-ID kopiëren: zet in Discord de ontwikkelaarsmodus aan, rechtsklik op het kanaal → ID kopiëren.")
    with st.form("kanalen"):
        invoer = {s: st.text_input(KANAAL_LABELS[s], inst.get(f"channel_{s}") or "") for s in KANAAL_SOORTEN}
        k1, k2 = st.columns(2)
        tijd = k1.text_input("Dagelijkse event-tussenstand (UU:MM)", inst.get("daily_update_time") or "10:00")
        herinnering = k2.number_input("Herinnering vóór start/einde (minuten)", 5, 1440,
                                      int(inst.get("reminder_minutes") or 60))
        k3, k4, k5 = st.columns(3)
        sync = k3.number_input("WOM-sync elke … minuten", 15, 1440, int(inst.get("sync_interval_minutes") or 60))
        rankcheck = k4.number_input("Rank-check elke … minuten", 30, 10080,
                                    int(inst.get("rank_check_interval_minutes") or 360))
        wom = k5.number_input("Wise Old Man groep-ID", 1, value=int(inst.get("wom_group_id") or 24359))
        if not st.form_submit_button("Opslaan", type="primary"):
            return
    try:
        waarden = {f"channel_{s}": parse_discord_id(v) for s, v in invoer.items()}
        waarden["daily_update_time"] = f"{parse_uur_minuut(tijd):%H:%M}"
    except (ValueError, EventFout) as fout:
        st.error(str(fout))
        return
    waarden |= {"reminder_minutes": int(herinnering), "sync_interval_minutes": int(sync),
                "rank_check_interval_minutes": int(rankcheck), "wom_group_id": int(wom)}
    gewijzigd = {k: v for k, v in waarden.items() if inst.get(k) != v}
    repo().zet_instellingen(gewijzigd)
    if gewijzigd:
        log_actie("Instellingen gewijzigd: " + ", ".join(gewijzigd))
    flash("Instellingen opgeslagen.")
    st.rerun()


def _ranks() -> None:
    st.subheader("Rank-ladder")
    st.caption("Alleen de automatische ranks gaan op diensttijd. Eind- en speciale ranks past de bot nooit aan.")
    tiers = repo().rank_tiers()
    df = pd.DataFrame([{"Rank": t.name, "Automatisch": t.is_auto, "Dagen nodig": t.min_days,
                        "Discord-rol-ID": t.discord_role_id or ""} for t in tiers])
    bewerkt = st.data_editor(
        df, hide_index=True, width="stretch", key="ranks",
        disabled=["Rank", "Automatisch"],
        column_config={"Dagen nodig": st.column_config.NumberColumn(min_value=0, max_value=10000, step=1)},
    )
    if not st.button("Ranks opslaan"):
        return
    wijzigingen = []
    for tier, (_, rij) in zip(tiers, bewerkt.iterrows()):
        velden = {}
        try:
            rol = parse_discord_id(str(rij["Discord-rol-ID"] or ""))
        except ValueError as fout:
            st.error(f"{tier.name}: {fout}")
            return
        if rol != tier.discord_role_id:
            velden["discord_role_id"] = rol
        dagen = None if pd.isna(rij["Dagen nodig"]) else int(rij["Dagen nodig"])
        if tier.is_auto and dagen is not None and dagen != tier.min_days:
            velden["min_days"] = dagen
        if velden:
            repo().werk_rank_bij(tier.name, velden)
            wijzigingen.append(tier.name)
    if wijzigingen:
        log_actie("Ranks gewijzigd: " + ", ".join(wijzigingen))
    flash(f"Ranks opgeslagen ({len(wijzigingen)} gewijzigd).")
    st.rerun()


def toon() -> None:
    st.title("⚙️ Instellingen")
    toon_flash()
    st.caption("Wijzigingen gelden direct: de bot leest de instellingen bij elke actie opnieuw.")
    inst = repo().instellingen()
    links, rechts = st.columns([1, 2])
    with links:
        _functies(inst)
    with rechts:
        _kanalen_en_tijden(inst)
    st.divider()
    _ranks()
