"""Gedeelde definities (JSON) voor bot en dashboard.

De JSON-bestanden hier zijn de bron van waarheid. Het dashboard heeft een kopie
in `dashboard/src/lib/gedeeld/`; `tests/test_gedeeld.py` bewaakt dat die gelijk blijft.
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

MAP = Path(__file__).resolve().parent


@cache
def laad(naam: str) -> dict[str, Any]:
    return json.loads((MAP / f"{naam}.json").read_text(encoding="utf-8"))
