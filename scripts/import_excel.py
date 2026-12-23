"""Eenmalige (herhaalbare) import van `vrienden vv.xlsx` naar Supabase.

Gebruik:
    python -m scripts.import_excel "pad/naar/vrienden vv.xlsx" --dry-run
    python -m scripts.import_excel "pad/naar/vrienden vv.xlsx"

- --dry-run leest en controleert alles, schrijft niets.
- De import is idempotent: bestaande leden (op RSN) worden bijgewerkt, niet gedupliceerd.
- Er worden geen meldingen verstuurd; 99's/Max worden bij de eerste WOM-sync
  als baseline vastgelegd.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

import openpyxl

from src.services.excel_import import ImportLid, ImportRapport, parse_rijen

STANDAARD_RANKS = {
    "Protector", "Bulwark", "Justiciar", "Sentry", "Guardian", "Warden", "Vanguard", "Templar",
    "Max Rank", "Nurse", "Gamer", "Berserker", "Gnome child", "Legend", "Lieutenant", "Captain",
    "General", "Deputy owner", "Owner",
}


def lees_excel(pad: Path, ranks: set[str]) -> ImportRapport:
    wb = openpyxl.load_workbook(pad, read_only=True, data_only=True)
    if "Blad1" not in wb.sheetnames:
        raise SystemExit(f"Tabblad 'Blad1' niet gevonden in {pad}")
    rijen = list(wb["Blad1"].iter_rows(values_only=True))
    if not rijen:
        raise SystemExit("Blad1 is leeg")
    return parse_rijen(rijen[0], rijen[1:], ranks)


def lid_velden(lid: ImportLid) -> dict:
    return {
        "discord_id": lid.discord_id,
        "discord_name": lid.discord_naam,
        "status": lid.status,
        "current_rank": lid.current_rank,
        "joined_clan_at": lid.joined_clan_at.isoformat() if lid.joined_clan_at else None,
        "skip_auto_rank_until_eligible": lid.skip_auto_rank_until_eligible,
        "notes": lid.notes,
        "ehb": lid.ehb,
        "source": "excel",
    }


def _sql_waarde(waarde) -> str:
    if waarde is None:
        return "null"
    if isinstance(waarde, bool):
        return "true" if waarde else "false"
    if isinstance(waarde, (int, float)):
        return repr(waarde)
    return "'" + str(waarde).replace("'", "''") + "'"


def als_sql(rapport: ImportRapport) -> str:
    """Idempotente SQL voor de import (handig via de Supabase SQL-editor of MCP,
    zonder service-key op de lokale machine). Bestaande RSN's worden bijgewerkt."""
    delen = ["begin;"]
    for lid in rapport.leden:
        v = lid_velden(lid)
        kolommen = ", ".join(v)
        waarden = ", ".join(_sql_waarde(x) for x in v.values())
        # Notities bewerkt staff in het dashboard: een nieuwe import laat ze staan.
        updates = ", ".join(f"{k} = {_sql_waarde(x)}" for k, x in v.items() if k != "notes")
        norm = _sql_waarde(lid.rsn_normalized)
        delen.append(
            f"with acc as (select member_id from public.member_accounts where rsn_normalized = {norm}),\n"
            f"upd as (update public.members set {updates} where id in (select member_id from acc) returning id),\n"
            f"ins as (insert into public.members ({kolommen}) select {waarden} "
            f"where not exists (select 1 from acc) returning id),\n"
            f"hist as (insert into public.rank_history (member_id, from_rank, to_rank, source) "
            f"select id, null, {_sql_waarde(lid.current_rank)}, 'import' from ins)\n"
            f"insert into public.member_accounts (member_id, rsn, rsn_normalized, is_primary) "
            f"select id, {_sql_waarde(lid.rsn)}, {norm}, true from ins "
            f"on conflict (rsn_normalized) do update set rsn = excluded.rsn;"
        )
    delen.append("commit;")
    return "\n".join(delen)


def druk_rapport(rapport: ImportRapport) -> None:
    print(json.dumps(rapport.samenvatting(), indent=2, ensure_ascii=False))
    for rij, reden in rapport.overgeslagen:
        print(f"  overgeslagen rij {rij}: {reden}")
    for w in rapport.waarschuwingen:
        print(f"  let op: {w}")


async def schrijf(rapport: ImportRapport) -> dict:
    from src.config import laad_config
    from src.db.repository import Repository

    config = laad_config(vereist_discord=False)
    repo = await Repository.verbind(config.supabase_url, config.supabase_service_key)
    run = await repo.start_run("excel_import")

    bestaande = await repo.alle_leden()
    per_rsn = {a["rsn_normalized"]: a for lid in bestaande for a in lid.get("member_accounts") or []}
    per_discord = {lid["discord_id"]: lid for lid in bestaande if lid.get("discord_id")}
    teller = {"nieuw": 0, "bijgewerkt": 0}

    for lid in rapport.leden:
        velden = lid_velden(lid)
        acc = per_rsn.get(lid.rsn_normalized)
        if acc:
            velden.pop("notes")
            ander = per_discord.get(lid.discord_id) if lid.discord_id else None
            if ander and ander["id"] != acc["member_id"]:
                velden["discord_id"] = None  # zou botsen met ander lid; laat ongekoppeld
            await repo.werk_lid_bij(acc["member_id"], velden)
            await repo.werk_account_bij(acc["id"], {"rsn": lid.rsn})
            teller["bijgewerkt"] += 1
            continue
        if lid.discord_id and lid.discord_id in per_discord:
            velden["discord_id"] = None
        nieuw = await repo.maak_lid(velden)
        if nieuw.get("discord_id"):
            per_discord[nieuw["discord_id"]] = nieuw
        acc = await repo.maak_account({
            "member_id": nieuw["id"], "rsn": lid.rsn, "rsn_normalized": lid.rsn_normalized, "is_primary": True,
        })
        per_rsn[lid.rsn_normalized] = acc
        if lid.current_rank:
            await repo.log_rank_wijziging(nieuw["id"], None, lid.current_rank, "import")
        teller["nieuw"] += 1

    details = {**rapport.samenvatting(), **teller}
    await repo.eind_run(run, True, details)
    return details


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Importeer vrienden vv.xlsx naar Supabase")
    parser.add_argument("bestand", type=Path)
    parser.add_argument("--dry-run", action="store_true", help="Alleen controleren, niets schrijven")
    parser.add_argument("--sql", type=Path,
                        help="Schrijf idempotente import-SQL naar dit bestand i.p.v. direct importeren")
    args = parser.parse_args(argv)

    if not args.bestand.exists():
        print(f"Bestand niet gevonden: {args.bestand}", file=sys.stderr)
        return 1

    rapport = lees_excel(args.bestand, STANDAARD_RANKS)
    druk_rapport(rapport)
    if args.sql:
        args.sql.write_text(als_sql(rapport), encoding="utf-8")
        print(f"\nSQL geschreven naar {args.sql}")
        return 0
    if args.dry_run:
        print("\nDry-run: er is niets weggeschreven.")
        return 0
    resultaat = asyncio.run(schrijf(rapport))
    print("\nImport klaar:", json.dumps(resultaat, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
