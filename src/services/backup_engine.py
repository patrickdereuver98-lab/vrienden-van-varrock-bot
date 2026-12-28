"""Back-up van de database: welke tabellen, wanneer, hoe lang bewaren, en terugzetten.

Puur en getest, zonder Discord of netwerk. De cog `backup` haalt de rijen op en `backup_opslag` zet het
bestand in de bucket. Het schema zit niet in de back-up: dat staat in `db/schema.sql`. Screenshots (Supabase
Storage) ook niet.
"""

from __future__ import annotations

import gzip
import json
import re
from collections.abc import Iterable, Mapping
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

AMSTERDAM = ZoneInfo("Europe/Amsterdam")
VERSIE = 1
UUR = 4  # 's nachts, als er niets loopt
BEWAAR_DAGEN = 30
TE_OUD = timedelta(hours=36)
MAP = "database/"

# Elke tabel met zijn primaire sleutel (voor vaste pagina's). Ouders staan vóór kinderen, zoals in schema.sql.
TABELLEN: dict[str, tuple[str, ...]] = {
    "rank_tiers": ("name",),
    "members": ("id",),
    "member_accounts": ("id",),
    "rank_history": ("id",),
    "skill_levels": ("account_id", "skill"),
    "announcements_log": ("id",),
    "events": ("id",),
    "bot_settings": ("key",),
    "sync_runs": ("id",),
    "bot_texts": ("key",),
    "event_winners": ("event_id", "rsn_normalized"),
    "bot_log": ("id",),
    "bot_opdrachten": ("id",),
    "bot_status": ("id",),
    "dashboard_gebruikers": ("user_id",),
    "bericht_templates": ("id",),
    "verzonden_berichten": ("id",),
    "bingos": ("id",),
    "bingo_vakjes": ("id",),
    "bingo_teams": ("id",),
    "bingo_inzendingen": ("id",),
    "osrs_items": ("naam",),
    "osrs_droptabellen": ("pagina",),
    "wom_hiscores": ("metric", "wom_player_id"),
    "stem_opties": ("id",),
    "rsn_historie": ("id",),
    "koppeling_status": ("koppeling",),
    "event_concepten": ("id",),
    "event_inzendingen": ("id",),
    "event_templates": ("id",),
    "ai_concepten": ("id",),
    "ai_voorbeelden": ("id",),
    "event_deelnemers": ("event_id", "discord_id"),
    "discord_leden": ("discord_id",),
    "koppel_voorstellen": ("member_id", "discord_id"),
    "koppel_meldingen": ("member_id",),
    "koppel_vooraf": ("discord_id",),
    "wiel_pets": ("naam",),
    "wiel_rondes": ("id",),
    "wiel_inzendingen": ("id",),
    "bot_verzonden": ("id",),
    "clanpot_mutaties": ("id",),
}
# Inlogsessies en de toegangslijst: de bot en de site maken die zelf opnieuw, dus niet bewaren.
OVERGESLAGEN = frozenset({"leden_toegang", "leden_toegang_stand", "leden_inlog", "leden_sessies"})

# Verplichte jsonb-kolommen. Een json-null (bv. een kanaal dat niet is gekozen) komt als gewone null terug en
# zou bij het terugzetten geweigerd worden.
JSON_VERPLICHT: dict[str, tuple[str, ...]] = {
    "announcements_log": ("payload",),
    "bingo_teams": ("kanalen",),
    "bot_opdrachten": ("payload",),
    "bot_settings": ("value",),
    "event_concepten": ("prijzen",),
    "event_inzendingen": ("items",),
    "event_templates": ("teksten", "regels"),
    "events": ("prijzen",),
    "osrs_droptabellen": ("drops",),
    "sync_runs": ("details",),
}

_NAAM = re.compile(rf"^{re.escape(MAP)}(\d{{4}}-\d{{2}}-\d{{2}})\.json\.gz$")
_KOLOM = re.compile(r"^[a-z_][a-z0-9_]*$")
_PER_INSERT = 500


class BackupFout(RuntimeError):
    pass


# ---------------------------------------------------------------------- wanneer
def lokale_dag(t: datetime) -> date:
    return t.astimezone(AMSTERDAM).date()


def moet_nu(laatste: datetime | None, nu: datetime) -> bool:
    """Eén per Nederlandse dag, vanaf 04:00. Is er nog nooit een gemaakt, dan meteen."""
    if laatste is None:
        return True
    return lokale_dag(laatste) < lokale_dag(nu) and nu.astimezone(AMSTERDAM).hour >= UUR


def controle(ingesteld: bool, laatste: datetime | None, fout: str | None, nu: datetime) -> tuple[bool | None, str]:
    """Voor de bewaking: (gelukt, detail). None = niets te melden."""
    if not ingesteld:
        return None, "Niet ingesteld: er wordt geen back-up gemaakt."
    if laatste is not None and nu - laatste <= TE_OUD:
        return True, f"Laatste back-up: {laatste.astimezone(AMSTERDAM):%d-%m %H:%M}."
    reden = f" {fout}" if fout else ""
    if laatste is None:
        return (False if fout else None), f"Er is nog geen back-up gemaakt.{reden}"
    return False, f"De laatste back-up is van {laatste.astimezone(AMSTERDAM):%d-%m %H:%M}.{reden}"


# ---------------------------------------------------------------------- bestanden
def bestandsnaam(nu: datetime) -> str:
    return f"{MAP}{lokale_dag(nu):%Y-%m-%d}.json.gz"


def op_te_ruimen(namen: Iterable[str], nu: datetime) -> list[str]:
    """Back-ups ouder dan de bewaartermijn. Onbekende bestanden blijven staan."""
    grens = lokale_dag(nu) - timedelta(days=BEWAAR_DAGEN)
    return sorted(n for n in namen if (m := _NAAM.match(n)) and date.fromisoformat(m[1]) < grens)


def nieuwste(namen: Iterable[str]) -> str | None:
    return max((n for n in namen if _NAAM.match(n)), default=None)


def pak_in(tabellen: Mapping[str, list[dict[str, Any]]], nu: datetime) -> bytes:
    if ontbreekt := TABELLEN.keys() - tabellen.keys():
        raise BackupFout(f"Tabellen ontbreken: {', '.join(sorted(ontbreekt))}")
    if not tabellen["members"]:
        raise BackupFout("Er zijn geen leden gelezen, dus deze back-up klopt niet.")
    inhoud = {"versie": VERSIE, "gemaakt_op": nu.isoformat(), "tabellen": dict(tabellen)}
    return gzip.compress(json.dumps(inhoud, ensure_ascii=False, separators=(",", ":")).encode())


def pak_uit(data: bytes) -> dict[str, list[dict[str, Any]]]:
    try:
        inhoud = json.loads(gzip.decompress(data))
        versie, tabellen = inhoud["versie"], inhoud["tabellen"]
    except (OSError, EOFError, ValueError, KeyError, TypeError) as fout:
        raise BackupFout("Dit is geen leesbare back-up.") from fout
    if versie != VERSIE:
        raise BackupFout(f"Onbekende versie van de back-up: {versie}")
    return tabellen


# ---------------------------------------------------------------------- terugzetten
def herstel_sql(tabellen: Mapping[str, list[dict[str, Any]]]) -> str:
    """SQL die alle tabellen leegmaakt en met de back-up vult, in één transactie: alles of niets.

    Draai eerst `db/schema.sql`. Foreign keys en triggers staan tijdens het vullen uit, zodat niets nog eens
    wordt uitgevoerd. Daarna gaan de tellers van de id's verder waar ze waren.
    """
    if vreemd := tabellen.keys() - TABELLEN.keys():
        raise BackupFout(f"Onbekende tabellen: {', '.join(sorted(vreemd))}")
    namen = [t for t in TABELLEN if t in tabellen]
    uit = ["begin;", "set local session_replication_role = replica;",
           "set local standard_conforming_strings = on;",
           "truncate " + ", ".join(f"public.{t}" for t in namen) + ";"]
    for tabel in namen:
        rijen = tabellen[tabel]
        for i in range(0, len(rijen), _PER_INSERT):
            deel = rijen[i:i + _PER_INSERT]
            # Alleen kolommen uit de back-up: een kolom die later bij het schema kwam, krijgt zijn standaard.
            kolommen = list(deel[0])
            if fout := [k for k in kolommen if not _KOLOM.match(k)]:
                raise BackupFout(f"Vreemde kolomnaam in {tabel}: {fout[0]}")
            lijst = ", ".join(f'"{k}"' for k in kolommen)
            keuze = ", ".join(f"coalesce(\"{k}\", 'null'::jsonb)" if k in JSON_VERPLICHT.get(tabel, ()) else f'"{k}"'
                              for k in kolommen)
            waarden = json.dumps(deel, ensure_ascii=False).replace("'", "''")
            uit.append(f"insert into public.{tabel} ({lijst}) overriding system value\n"
                       f"select {keuze} from jsonb_populate_recordset(null::public.{tabel}, '{waarden}'::jsonb);")
    uit.append("""do $$
declare k record;
begin
  for k in select table_name, column_name from information_schema.columns
            where table_schema = 'public' and is_identity = 'YES' loop
    execute format('select setval(pg_get_serial_sequence(%L, %L), coalesce(max(%I), 0) + 1, false) from public.%I',
                   'public.' || k.table_name, k.column_name, k.column_name, k.table_name);
  end loop;
end $$;""")
    uit.append("commit;")
    return "\n".join(uit) + "\n"
