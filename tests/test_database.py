"""Schema en back-up op een echte Postgres. Draait in CI, of lokaal met TEST_DATABASE_URL.

De database wordt leeggemaakt: wijs hem nooit naar een echte.
"""

import json
import os
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path

import pytest

from src.services import backup_engine as be

URL = os.getenv("TEST_DATABASE_URL", "")
DB = Path(__file__).parent.parent / "db"
LID = "00000000-0000-4000-8000-000000000001"
ACC = "00000000-0000-4000-8000-000000000002"
EVENT = "00000000-0000-4000-8000-000000000003"

pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL niet ingesteld")


def psql(sql: str) -> str:
    r = subprocess.run(["psql", URL, "-v", "ON_ERROR_STOP=1", "-qAtX"], input=sql, text=True, capture_output=True)
    assert r.returncode == 0, r.stderr[-2000:]
    return r.stdout


@pytest.fixture(scope="module", autouse=True)
def schema():
    assert "supabase" not in URL
    psql("drop schema if exists public, auth, storage cascade; create schema public;"
         "drop role if exists anon, authenticated, service_role;")
    psql((DB / "ci_basis.sql").read_text())
    psql((DB / "schema.sql").read_text())


def _alles() -> dict[str, list[dict]]:
    return {t: json.loads(psql(f"select coalesce(json_agg(x order by {', '.join(k)}), '[]') from public.{t} x"))
            for t, k in be.TABELLEN.items()}


def test_schema_kan_opnieuw_draaien_met_gegevens_erin():
    sql = (DB / "schema.sql").read_text()
    lijst = re.findall(r"bot_opdrachten_soort_check\s+check \(soort in \(([^)]*)\)", sql)
    assert len(lijst) == 1  # één lijst, anders keurt een oude lijst bestaande rijen af
    for soort in re.findall(r"'(\w+)'", lijst[0]):
        psql(f"insert into public.bot_opdrachten (soort, status) values ('{soort}', 'klaar')")
    psql(sql)


def test_verplichte_json_kolommen_zijn_bekend():
    rijen = psql("select table_name || '.' || column_name from information_schema.columns c"
                 " join information_schema.tables t using (table_schema, table_name)"
                 " where table_schema = 'public' and table_type = 'BASE TABLE'"
                 " and data_type = 'jsonb' and c.is_nullable = 'NO'").split()
    assert set(rijen) == {f"{t}.{k}" for t, ks in be.JSON_VERPLICHT.items() for k in ks}


def test_backup_terugzetten_geeft_precies_dezelfde_database():
    psql(f"""
        insert into public.members (id, status, current_rank, notes)
            select '{LID}', 'actief', name, E'Zoë\\'s "notitie"\\n🎉 \\\\ $$' from public.rank_tiers limit 1;
        insert into public.member_accounts (id, member_id, rsn, rsn_normalized, is_primary)
            values ('{ACC}', '{LID}', 'Test Speler', 'test speler', true);
        insert into public.skill_levels (account_id, skill, level, experience)
            select '{ACC}', 'skill' || n, 99, 4600000000 + n from generate_series(1, 1200) n;
        insert into public.events (id, type, title, metric, starts_at, ends_at)
            values ('{EVENT}', 'BOTW', 'Zulrah', 'zulrah', now(), now() + interval '7 days');
        insert into public.announcements_log (kind, dedupe_key, member_id) values ('rank_up', 'rank_up:1', '{LID}');
        insert into public.bot_settings (key, value) values ('proef', '{{"a": [1, null, "x"]}}'), ('leeg', 'null');
        insert into public.clanpot_mutaties (soort, bedrag, wie, door) values ('donatie', 378000000, 'x', 'test');
    """)
    voor = _alles()
    assert len(voor["skill_levels"]) == 1200
    herstel = be.herstel_sql(be.pak_uit(be.pak_in(voor, datetime.now(timezone.utc))))

    # Alles kwijt en daarna zelfs verkeerde gegevens erin: het herstel moet dat overschrijven.
    psql("truncate public.members, public.events, public.clanpot_mutaties, public.bot_settings cascade;"
         "insert into public.bot_settings (key, value) values ('fout', 'true');")
    psql(herstel)
    assert _alles() == voor

    # Nieuwe regels botsen niet met teruggezette id's.
    hoogste = max(r["id"] for r in voor["announcements_log"])
    nieuw = psql("insert into public.announcements_log (kind, dedupe_key) values ('max', 'max:1') returning id")
    assert int(nieuw) == hoogste + 1


def test_rijen_zonder_ouder_komen_niet_terug():
    """Een dashboardgebruiker zonder inlogaccount (nieuw project), of een lid dat tijdens de back-up verdween."""
    voor = _alles()
    weg = "00000000-0000-4000-8000-0000000000ff"
    melding = {**voor["announcements_log"][0], "id": 999, "dedupe_key": "w", "member_id": weg}
    psql(be.herstel_sql(voor | {
        "dashboard_gebruikers": [{"user_id": weg, "gebruikersnaam": "test-gebruiker", "methode": "discord",
                                  "status": "wachtend", "rol": "beheerder",
                                  "aangevraagd_op": "2026-12-28T04:00:00Z", "eigenaar": False}],
        "rank_history": [{"id": 1, "member_id": weg, "to_rank": "x", "source": "x",
                          "changed_at": "2026-12-28T04:00:00Z"}],
        "announcements_log": [*voor["announcements_log"], melding]}))
    assert psql("select count(*) from public.dashboard_gebruikers").strip() == "0"
    assert psql("select count(*) from public.rank_history").strip() == "0"
    assert psql("select member_id is null from public.announcements_log where id = 999").strip() == "t"
    psql(be.herstel_sql(voor))
    assert _alles() == voor


def test_koppelingen_tussen_tabellen_hebben_een_kolom():
    # `herstel_sql` ruimt weesrijen per kolom op; een samengestelde foreign key vraagt daar aandacht.
    assert psql("select count(*) from pg_constraint where contype = 'f' and cardinality(conkey) > 1"
                " and connamespace = 'public'::regnamespace").strip() == "0"


def test_herstel_is_alles_of_niets():
    voor = _alles()
    kapot = be.herstel_sql({**voor, "members": [{"id": LID, "bestaat_niet": 1}]})
    r = subprocess.run(["psql", URL, "-v", "ON_ERROR_STOP=1", "-qX"], input=kapot, text=True, capture_output=True)
    assert r.returncode != 0
    assert _alles() == voor


def test_uitval_van_de_bot_wordt_een_keer_gemeld():
    # Nagemaakte pg_net: legt vast wat er verstuurd zou worden.
    psql("""
        create schema net; create table net.verstuurd (id bigserial, url text, body jsonb);
        create table net._http_response (id bigint, status_code integer);
        create function net.http_post(url text, body jsonb) returns bigint language sql as
          $$ insert into net.verstuurd (url, body) values (url, body) returning id $$;
        delete from public.bot_uitval; delete from public.bot_status;
    """)
    meld = "select public.meld_bot_uitval();"
    try:
        assert psql(meld).strip() == "f"  # de bot draaide nog nooit
        psql("insert into public.bot_status (id, laatst_gezien) values (1, now() - interval '20 minutes');")
        assert psql(meld).strip() == "f"  # nog geen webhook
        psql("insert into public.bot_uitval (webhook) values ('https://discord.com/api/webhooks/1/geheim');")
        assert psql(meld + meld).split() == ["t", "f"]
        psql("insert into net._http_response values (1, 429);")
        assert psql(meld).strip() == "t"  # Discord nam het niet aan: nog een keer
        psql("insert into net._http_response values (2, 204);")
        assert psql(meld + meld).split() == ["f", "f"]
        psql("update public.bot_status set laatst_gezien = now();")
        assert psql(meld).strip() == "f"
        psql("update public.bot_status set laatst_gezien = now() - interval '11 minutes';")
        assert psql(meld).strip() == "t"  # een nieuwe uitval telt weer
        assert psql("select count(*), min(url), bool_and(body->>'content' like '%De bot is offline%')"
                    " from net.verstuurd").strip() == "3|https://discord.com/api/webhooks/1/geheim|t"
    finally:
        psql("drop schema net cascade; delete from public.bot_uitval; delete from public.bot_status;")


def test_alleen_de_service_role_mag_bij_de_tabellen():
    mag = ("select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v')"
           " and {}has_table_privilege('{}', oid, 'select');")
    assert psql(mag.format("not ", "service_role") + mag.format("", "anon") + mag.format("", "authenticated")
                ).split() == ["0", "0", "0"]


def test_prijs_kan_maar_een_keer_uit_de_clanpot():
    rij = "insert into public.clanpot_mutaties (soort, bedrag, prijs, status) values ('uitkering', -5, 'e|piet', '{}');"
    psql(rij.format("geteld"))
    r = subprocess.run(["psql", URL, "-v", "ON_ERROR_STOP=1", "-qX"], input=rij.format("geteld"),
                       text=True, capture_output=True)
    assert r.returncode != 0
    psql("update public.clanpot_mutaties set status = 'genegeerd' where prijs = 'e|piet';" + rij.format("geteld")
         + "delete from public.clanpot_mutaties where prijs = 'e|piet';")
