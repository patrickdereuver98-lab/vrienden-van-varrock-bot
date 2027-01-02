"""Back-up van de database: welke tabellen, wanneer, hoe lang bewaren, en terugzetten.

Puur en getest, zonder Discord of netwerk. De cog `backup` haalt de rijen op en `backup_opslag` zet het
bestand in de bucket. Het schema zit niet in de back-up: dat staat in `db/schema.sql`. Screenshots (Supabase
Storage) ook niet.
"""

from __future__ import annotations

import gzip
import json
import re
from collections.abc import Iterable, Mapping, Sequence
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
# Inlogsessies, de toegangslijst en de webhook: de bot en de site maken die zelf opnieuw, dus niet bewaren.
OVERGESLAGEN = frozenset({"leden_toegang", "leden_toegang_stand", "leden_inlog", "leden_sessies",
                          "bot_uitval"})

# Kolommen die niet meer in het schema staan, maar nog wel in back-ups van eerder.
VERVALLEN: dict[str, tuple[str, ...]] = {"members": ("maatje_member_id",)}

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

# Hierin zit de geschiedenis die nergens anders staat. Is daar ineens de helft van weg, dan ruimen we niets op.
KERN = ("members", "rank_history", "announcements_log", "events", "event_winners", "clanpot_mutaties")
_KERN_MINIMAAL = 10

_NAAM = re.compile(rf"^{re.escape(MAP)}(\d{{4}}-\d{{2}}-\d{{2}})_\d{{4}}\.json\.gz$")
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


def controle(ingesteld: bool, laatste: datetime | None, fout: str | None, nu: datetime,
             let_op: str | None = None) -> tuple[bool | None, str]:
    """Voor de bewaking: (gelukt, detail). None = niets te melden. `let_op` = wel gemaakt, maar er is iets mis."""
    if not ingesteld:
        return None, "Niet ingesteld: er wordt geen back-up gemaakt."
    if let_op:
        return False, let_op
    if laatste is not None and nu - laatste <= TE_OUD:
        return True, f"Laatste back-up: {laatste.astimezone(AMSTERDAM):%d-%m %H:%M}."
    reden = f" {fout}" if fout else ""
    if laatste is None:
        return (False if fout else None), f"Er is nog geen back-up gemaakt.{reden}"
    return False, f"De laatste back-up is van {laatste.astimezone(AMSTERDAM):%d-%m %H:%M}.{reden}"


# ---------------------------------------------------------------------- bestanden
def bestandsnaam(nu: datetime) -> str:
    """Met het tijdstip erin: een nieuwe back-up schrijft nooit over een oudere heen."""
    return f"{MAP}{nu.astimezone(AMSTERDAM):%Y-%m-%d_%H%M}.json.gz"


def op_te_ruimen(namen: Iterable[str], nu: datetime) -> list[str]:
    """Back-ups van 30 dagen of ouder. Onbekende bestanden blijven staan."""
    grens = lokale_dag(nu) - timedelta(days=BEWAAR_DAGEN)
    return sorted(n for n in namen if (m := _NAAM.match(n)) and date.fromisoformat(m[1]) <= grens)


def nieuwste(namen: Iterable[str]) -> str | None:
    return max((n for n in namen if _NAAM.match(n)), default=None)


def gekrompen(oud: Mapping[str, list[Any]], nieuw: Mapping[str, list[Any]]) -> str | None:
    """Welke belangrijke tabel is meer dan de helft kwijt? Bijvoorbeeld omdat de bot op een lege database draait."""
    for tabel in KERN:
        voor, na = len(oud.get(tabel, ())), len(nieuw.get(tabel, ()))
        if voor >= _KERN_MINIMAAL and na * 2 < voor:
            return f"{tabel} ging van {voor} naar {na} regels"
    return None


def na_sleutel(sleutel: Sequence[str], rij: Mapping[str, Any]) -> str:
    """PostgREST-filter voor alle rijen na `rij`, op volgorde van de sleutel.

    Bladeren op rijnummer slaat rijen over of leest ze dubbel als er tussendoor iets bij komt of weggaat.
    """
    def q(waarde: Any) -> str:
        return '"' + str(waarde).replace("\\", "\\\\").replace('"', '\\"') + '"'

    delen = []
    for i, kolom in enumerate(sleutel):
        eisen = [f"{k}.eq.{q(rij[k])}" for k in sleutel[:i]] + [f"{kolom}.gt.{q(rij[kolom])}"]
        delen.append(f"and({','.join(eisen)})" if i else eisen[0])
    return ",".join(delen)


def pak_in(tabellen: Mapping[str, list[dict[str, Any]]], nu: datetime) -> bytes:
    if ontbreekt := TABELLEN.keys() - tabellen.keys():
        raise BackupFout(f"Tabellen ontbreken: {', '.join(sorted(ontbreekt))}")
    if not tabellen["members"]:
        raise BackupFout("Er zijn geen leden gelezen, dus deze back-up klopt niet.")
    for tabel, rijen in tabellen.items():
        if len({tuple(r.get(k) for k in TABELLEN[tabel]) for r in rijen}) != len(rijen):
            raise BackupFout(f"Dubbele regels gelezen in {tabel}.")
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
    wordt uitgevoerd. Rijen zonder ouder (net verwijderd tijdens de back-up, of een dashboardgebruiker zonder
    inlogaccount in een nieuw project) gaan daarna weg. De tellers van de id's gaan verder waar ze waren.
    """
    if vreemd := tabellen.keys() - TABELLEN.keys():
        raise BackupFout(f"Onbekende tabellen: {', '.join(sorted(vreemd))}")
    namen = [t for t in TABELLEN if t in tabellen]
    # psql in Windows kiest anders zelf een tekenset en maakt van "Zoë" iets onleesbaars.
    uit = ["set client_encoding = 'UTF8';", "begin;", "set local session_replication_role = replica;",
           "set local standard_conforming_strings = on;",
           "truncate " + ", ".join(f"public.{t}" for t in namen) + ";"]
    for tabel in namen:
        rijen = tabellen[tabel]
        for i in range(0, len(rijen), _PER_INSERT):
            deel = rijen[i:i + _PER_INSERT]
            # Alleen kolommen uit de back-up: een kolom die later bij het schema kwam, krijgt zijn standaard.
            kolommen = [k for k in deel[0] if k not in VERVALLEN.get(tabel, ())]
            if fout := [k for k in kolommen if not _KOLOM.match(k)]:
                raise BackupFout(f"Vreemde kolomnaam in {tabel}: {fout[0]}")
            lijst = ", ".join(f'"{k}"' for k in kolommen)
            keuze = ", ".join(f"coalesce(\"{k}\", 'null'::jsonb)" if k in JSON_VERPLICHT.get(tabel, ()) else f'"{k}"'
                              for k in kolommen)
            waarden = json.dumps(deel, ensure_ascii=False).replace("'", "''")
            uit.append(f"insert into public.{tabel} ({lijst}) overriding system value\n"
                       f"select {keuze} from jsonb_populate_recordset(null::public.{tabel}, '{waarden}'::jsonb);")
    uit.append("""do $$
declare k record; n bigint; bezig boolean := true;
begin
  while bezig loop
    bezig := false;
    for k in select c.conrelid::regclass as kind, c.confrelid::regclass as ouder, c.confdeltype as soort,
                    a.attname as kolom, b.attname as sleutel
               from pg_constraint c
               join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
               join pg_attribute b on b.attrelid = c.confrelid and b.attnum = c.confkey[1]
              where c.contype = 'f' and c.connamespace = 'public'::regnamespace loop
      execute case when k.soort = 'c' then format('delete from %s x', k.kind)
                   else format('update %s x set %I = null', k.kind, k.kolom) end
        || format(' where x.%I is not null and not exists (select 1 from %s o where o.%I = x.%I)',
                  k.kolom, k.ouder, k.sleutel, k.kolom);
      get diagnostics n = row_count;
      if n > 0 then
        bezig := true;
        raise notice '% regels in % hadden geen % meer', n, k.kind, k.ouder;
      end if;
    end loop;
  end loop;
  for k in select table_name, column_name from information_schema.columns
            where table_schema = 'public' and is_identity = 'YES' loop
    execute format('select setval(pg_get_serial_sequence(%L, %L), coalesce(max(%I), 0) + 1, false) from public.%I',
                   'public.' || k.table_name, k.column_name, k.column_name, k.table_name);
  end loop;
end $$;""")
    uit.append("commit;")
    return "\n".join(uit) + "\n"
