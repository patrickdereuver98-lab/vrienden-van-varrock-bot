"""Bot en dashboard delen definities via JSON; de kopie in het dashboard moet gelijk zijn."""

from pathlib import Path

import pytest

BRON = Path(__file__).resolve().parent.parent / "src" / "gedeeld"
KOPIE = BRON.parent.parent / "dashboard" / "src" / "lib" / "gedeeld"


@pytest.mark.parametrize("naam", sorted(p.name for p in BRON.glob("*.json")))
def test_dashboard_kopie_is_gelijk(naam):
    assert (KOPIE / naam).read_text(encoding="utf-8") == (BRON / naam).read_text(encoding="utf-8"), (
        f"dashboard/src/lib/gedeeld/{naam} wijkt af: kopieer src/gedeeld/{naam} opnieuw"
    )
