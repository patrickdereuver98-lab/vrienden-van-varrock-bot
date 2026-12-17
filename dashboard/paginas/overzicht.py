"""Overzicht: kerncijfers, rank-ups (recent en binnenkort), meldingen en syncs."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pandas as pd
import streamlit as st

from dashboard.data import lid_invoer, primaire_rsn
from dashboard.gedeeld import TZ, lokaal, repo
from src.services.rank_engine import volgende_rankup

SOORT_LABELS = {
    "rank_up": "Rank-up", "level_99": "99", "max": "Max", "welkom": "Welkom",
    "event_aankondiging": "Event aangekondigd", "event_start": "Event gestart",
    "event_dagelijkse_update": "Tussenstand", "event_herinnering_start": "Herinnering start",
    "event_herinnering_einde": "Herinnering einde", "event_einde": "Uitslag",
}


def _binnenkort(leden: list[dict], dagen: int) -> pd.DataFrame:
    tiers = repo().rank_tiers()
    vandaag = datetime.now(TZ).date()
    rijen = []
    for lid in leden:
        if lid.get("status") != "actief":
            continue
        uitkomst = volgende_rankup(lid_invoer(lid), tiers)
        if uitkomst and uitkomst[1] <= vandaag + timedelta(days=dagen):
            tier, datum = uitkomst
            rijen.append({"RSN": primaire_rsn(lid) or "?", "Nu": lid.get("current_rank"), "Wordt": tier.name,
                          "Datum": datum, "Status": "klaar, wacht op rank-check" if datum <= vandaag else "binnenkort"})
    return pd.DataFrame(rijen).sort_values("Datum") if rijen else pd.DataFrame()


def toon() -> None:
    st.title("📊 Overzicht")
    r = repo()
    inst = r.instellingen()
    leden = r.leden()
    actief = [l for l in leden if l.get("status") == "actief"]
    events = r.events(50)
    lopend = [e for e in events if e["status"] in ("gepland", "actief")]

    if inst.get("test_mode", True):
        st.warning("🧪 De testmodus staat aan: meldingen gaan naar het testkanaal en de bot past geen rollen aan.")

    k = st.columns(5)
    k[0].metric("Actieve leden", len(actief))
    k[1].metric("Gekoppeld aan Discord", sum(1 for l in actief if l.get("discord_id")))
    k[2].metric("Koppeling nodig", sum(1 for l in leden if l.get("status") == "koppeling_nodig"))
    k[3].metric("Lopende/geplande events", len(lopend))
    k[4].metric("Laatste WOM-sync", lokaal(inst.get("last_wom_sync"), "%d-%m %H:%M"))

    links, rechts = st.columns(2)
    with links:
        st.subheader("Rank-ups (laatste 30 dagen)")
        rankups = r.recente_rankups(30)
        if rankups:
            st.dataframe(pd.DataFrame([{
                "Wanneer": lokaal(x["changed_at"]), "RSN": x["rsn"] or "?", "Van": x["from_rank"],
                "Naar": x["to_rank"], "Door": "bot" if x["source"] == "auto" else "staff",
            } for x in rankups]), hide_index=True, width="stretch")
        else:
            st.caption("Nog geen rank-ups. In testmodus worden ranks niet echt aangepast.")

        st.subheader("Binnenkort een rank-up")
        dagen = st.slider("Vooruitkijken (dagen)", 1, 60, 14)
        binnenkort = _binnenkort(leden, dagen)
        if binnenkort.empty:
            st.caption("Niemand in deze periode.")
        else:
            st.dataframe(binnenkort, hide_index=True, width="stretch")

    with rechts:
        st.subheader("Laatste meldingen van de bot")
        meldingen = r.recente_meldingen(40)
        if meldingen:
            st.dataframe(pd.DataFrame([{
                "Wanneer": lokaal(m["created_at"]),
                "Soort": ("🧪 " if m["dedupe_key"].startswith("test:") else "")
                         + SOORT_LABELS.get(m["kind"], m["kind"]),
                "Wie/wat": (m.get("payload") or {}).get("rsn") or (m.get("payload") or {}).get("naar") or "",
            } for m in meldingen]), hide_index=True, width="stretch")
        else:
            st.caption("Nog geen meldingen.")

        st.subheader("Synchronisaties")
        runs = r.sync_runs(10)
        if runs:
            st.dataframe(pd.DataFrame([{
                "Start": lokaal(x["started_at"]), "Soort": x["kind"],
                "Status": {"ok": "✅ ok", "fout": "❌ fout", "bezig": "⏳ bezig"}.get(x["status"], x["status"]),
                "Details": ", ".join(f"{k}: {v}" for k, v in (x.get("details") or {}).items()),
            } for x in runs]), hide_index=True, width="stretch")

    st.caption(f"Bijgewerkt om {datetime.now(timezone.utc).astimezone(TZ):%H:%M:%S}. Ververs de pagina voor nieuwe gegevens.")
