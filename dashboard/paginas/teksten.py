"""Teksten: welkomstbericht, clanregels, felicitaties en rank-up-melding bekijken en bewerken."""

from __future__ import annotations

import streamlit as st

from dashboard.gedeeld import flash, gebruiker, log_actie, lokaal, repo, toon_flash
from src.services.teksten import DEFINITIES, TekstDefinitie, max_lengte, onbekende_placeholders, vul_in

VOORBEELD = {
    "mention": "@NieuwLid", "naam": "NieuwLid", "server": "Vrienden van Varrock", "wie": "@Jan (Jan)",
    "skill": "Woodcutting", "aantal_99s": 3, "rsn": "Jan", "dagen": 90, "van": "Bulwark", "naar": "Justiciar",
}


def _bewerk(d: TekstDefinitie, opgeslagen: dict) -> None:
    rij = opgeslagen.get(d.key)
    huidig = (rij or {}).get("inhoud") or d.standaard
    st.caption(d.uitleg)
    if d.placeholders:
        st.caption("Beschikbaar: " + ", ".join(f"`{{{p}}}`" for p in d.placeholders))
    if rij:
        st.caption(f"Laatst aangepast {lokaal(rij.get('updated_at'))} door {rij.get('updated_by') or 'onbekend'}.")
    else:
        st.caption("Dit is de ingebouwde standaardtekst.")

    limiet = max_lengte(d.key)
    with st.form(f"tekst_{d.key}"):
        nieuw = st.text_area("Tekst", huidig, height=220, max_chars=limiet, key=f"veld_{d.key}")
        k1, k2 = st.columns([1, 1])
        opslaan = k1.form_submit_button("Opslaan", type="primary")
        herstel = k2.form_submit_button("Terug naar standaardtekst", disabled=rij is None)

    if opslaan:
        if not nieuw.strip():
            st.error("De tekst mag niet leeg zijn. Gebruik 'Terug naar standaardtekst' om te herstellen.")
            return
        repo().zet_tekst(d.key, nieuw.strip(), gebruiker())
        log_actie(f"Tekst aangepast: {d.titel}")
        flash(f"{d.titel} opgeslagen. De bot gebruikt hem vanaf het volgende bericht.")
        st.rerun()
    if herstel:
        repo().verwijder_tekst(d.key)
        log_actie(f"Tekst teruggezet naar standaard: {d.titel}")
        flash(f"{d.titel} staat weer op de standaardtekst.")
        st.rerun()

    onbekend = onbekende_placeholders(d.key, huidig)
    if onbekend:
        st.warning("Deze placeholders kent de bot niet en blijven letterlijk staan: "
                   + ", ".join(f"`{{{p}}}`" for p in onbekend))
    with st.expander("Voorbeeld"):
        st.markdown(vul_in(huidig, VOORBEELD, limiet))


def toon() -> None:
    st.title("✏️ Teksten")
    toon_flash()
    st.write("Hier pas je de vaste teksten van de bot aan. Felicitaties schrijft de bot normaal met AI; "
             "de teksten hieronder gebruikt hij als AI uit staat of niet reageert.")
    opgeslagen = repo().teksten()
    tabs = st.tabs([d.titel for d in DEFINITIES])
    for tab, d in zip(tabs, DEFINITIES):
        with tab:
            _bewerk(d, opgeslagen)
