"""Maakt van een back-up een SQL-bestand om terug te zetten. Schrijft zelf niets naar de database.

    python -m scripts.herstel_backup --lijst                   # welke back-ups staan er?
    python -m scripts.herstel_backup laatste herstel.sql       # de nieuwste uit de bucket
    python -m scripts.herstel_backup 2026-12-28_0400.json.gz herstel.sql

Daarna, zie DEPLOY.md: eerst `db/schema.sql`, dan `herstel.sql`. Let op: het SQL-bestand maakt de tabellen
eerst leeg en bevat persoonsgegevens. Deel het niet en gooi het na gebruik weg.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from fnmatch import fnmatch
from pathlib import Path

from dotenv import load_dotenv

from src.services import backup_engine as be
from src.services.backup_opslag import BackupOpslag, bucket_uit_omgeving


def _opslag() -> BackupOpslag:
    load_dotenv()
    config = bucket_uit_omgeving()
    if config is None:
        sys.exit("De bucket is niet ingesteld (BACKUP_… in .env, zie .env.example).")
    return BackupOpslag(config)


async def _haal(bron: str) -> bytes:
    if Path(bron).is_file():
        return Path(bron).read_bytes()
    opslag = _opslag()
    naam = be.nieuwste(await opslag.namen(be.MAP)) if bron == "laatste" else be.MAP + bron.removeprefix(be.MAP)
    if naam is None:
        sys.exit("Er staat nog geen back-up in de bucket.")
    print(f"Ophalen: {naam}")
    return await opslag.lees(naam)


def main() -> None:
    p = argparse.ArgumentParser(description="Back-up omzetten naar SQL om terug te zetten")
    p.add_argument("bron", nargs="?", default="laatste", help="'laatste', een naam uit --lijst of een bestand")
    p.add_argument("doel", nargs="?", default="herstel.sql")
    p.add_argument("--lijst", action="store_true", help="alleen tonen welke back-ups er zijn")
    a = p.parse_args()
    if not fnmatch(Path(a.doel).name, "herstel*.sql"):
        p.error("Noem het bestand herstel….sql: die namen staan in .gitignore, zodat het nooit op GitHub komt.")
    if a.lijst:
        print("\n".join(sorted(asyncio.run(_opslag().namen(be.MAP)))) or "Nog geen back-ups.")
        return
    try:
        tabellen = be.pak_uit(asyncio.run(_haal(a.bron)))
        Path(a.doel).write_text(be.herstel_sql(tabellen), encoding="utf-8")
    except be.BackupFout as fout:
        sys.exit(str(fout))
    print(f"{a.doel} staat klaar: {sum(len(r) for r in tabellen.values())} regels in {len(tabellen)} tabellen.")


if __name__ == "__main__":
    main()
