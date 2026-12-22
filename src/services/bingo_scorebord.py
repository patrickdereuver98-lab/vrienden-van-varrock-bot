"""Live scorebord en geschiedenis van de PvM-bingo: puur rekenwerk, zonder Discord of netwerk.

- `eindstand` zet de teams op volgorde (lijnen, dan vakjes) met gedeelde plekken bij gelijke stand.
- `stand_sleutel` verandert alleen als er echt iets is afgevinkt of uitgevinkt, zodat de bot het
  scorebord in Discord alleen dan bewerkt.
- `uitslag_json` bevriest de eindstand in `bingos.uitslag` voor de geschiedenis.
"""

from __future__ import annotations

import hashlib
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from src.services.bingo_engine import GOEDGEKEURD, Team, Vakje, tegel_standen, voortgang

MEDAILLES = {1: "🥇", 2: "🥈", 3: "🥉"}


@dataclass(frozen=True)
class Plek:
    plek: int
    team: str
    team_id: str
    vakjes: int
    totaal: int
    lijnen: int
    vol: bool
    drops: int = 0
    topper: str | None = None      # wie in dit team de meeste drops instuurde
    af: frozenset[int] = frozenset()  # posities die af zijn (voor de minikaart)

    def tekst(self) -> str:
        lijnen = "1 lijn" if self.lijnen == 1 else f"{self.lijnen} lijnen"
        extra = " · volle kaart!" if self.vol else ""
        return f"{self.vakjes}/{self.totaal} vakjes · {lijnen}{extra}"


@dataclass(frozen=True)
class Afvinking:
    team: str
    tegel: int          # 1-based
    tegelnaam: str
    item: str | None
    naam: str


def _goedgekeurd(inzendingen: Iterable[Mapping]) -> list[Mapping]:
    return [i for i in inzendingen if i.get("status") == GOEDGEKEURD and i.get("vakje_id") and i.get("team_id")]


def eindstand(grootte: int, teams: Iterable[Team], vakjes: Sequence[Vakje],
              inzendingen: Sequence[Mapping]) -> list[Plek]:
    """Teams op volgorde van lijnen, dan vakjes. Gelijke stand = gedeelde plek."""
    goed = _goedgekeurd(inzendingen)
    rijen: list[tuple[Team, Any, int, str | None, frozenset[int]]] = []
    for t in teams:
        standen = tegel_standen(vakjes, inzendingen, t.id)
        af = frozenset(v.positie for v in vakjes if standen[v.id].af)
        eigen = [i for i in goed if i.get("team_id") == t.id]
        tellers = Counter(str(i.get("naam")) for i in eigen if i.get("naam") and i.get("bron") != "handmatig")
        topper = min(tellers, key=lambda n: (-tellers[n], n.lower())) if tellers else None
        rijen.append((t, voortgang(grootte, set(af)), len(eigen), topper, af))
    rijen.sort(key=lambda r: (-r[1].lijnen, -r[1].vakjes, r[0].naam.lower()))
    uit: list[Plek] = []
    for i, (t, v, drops, topper, af) in enumerate(rijen):
        vorige = uit[-1] if uit else None
        gelijk = vorige is not None and (vorige.lijnen, vorige.vakjes) == (v.lijnen, v.vakjes)
        plek = vorige.plek if gelijk and vorige else i + 1
        uit.append(Plek(plek, t.naam, t.id, v.vakjes, v.totaal, v.lijnen, v.vol, drops, topper, af))
    return uit


def stand_sleutel(inzendingen: Iterable[Mapping], teams: Iterable[Team] = ()) -> str:
    """Vingerafdruk van alles wat telt (en de teamnamen). Gelijk = het scorebord hoeft niet bewerkt te worden."""
    delen = sorted(f"team|{t.id}|{t.naam}" for t in teams) + sorted(
        f"{i.get('id')}|{i.get('team_id')}|{i.get('vakje_id')}|{i.get('item') or ''}|{i.get('aantal') or 1}"
        for i in _goedgekeurd(inzendingen))
    return hashlib.sha1("\n".join(delen).encode()).hexdigest()


def recente_afvinkingen(vakjes: Iterable[Vakje], teams: Iterable[Team], inzendingen: Iterable[Mapping],
                        aantal: int = 5) -> list[Afvinking]:
    """De laatste goedgekeurde drops, nieuwste eerst."""
    per_vakje = {v.id: v for v in vakjes}
    per_team = {t.id: t for t in teams}
    goed = sorted(_goedgekeurd(inzendingen), key=lambda i: str(i.get("created_at") or ""), reverse=True)
    uit: list[Afvinking] = []
    for i in goed:
        vakje, team = per_vakje.get(str(i["vakje_id"])), per_team.get(str(i["team_id"]))
        if vakje is None or team is None:
            continue
        uit.append(Afvinking(team.naam, vakje.positie + 1, vakje.naam, i.get("item") or None,
                             str(i.get("naam") or "staff")))
        if len(uit) >= aantal:
            break
    return uit


def eindtijd(bingo: Mapping[str, Any]) -> datetime | None:
    """Het geplande einde van een bingo (`bingos.eind_op`), of None als staff hem zelf stopt."""
    try:
        return datetime.fromisoformat(str(bingo["eind_op"]).replace("Z", "+00:00"))
    except (KeyError, ValueError):
        return None


def is_verlopen(bingo: Mapping[str, Any], nu: datetime) -> bool:
    einde = eindtijd(bingo)
    return bingo.get("status") == "actief" and einde is not None and einde <= nu


def plek_regel(p: Plek) -> str:
    teken = MEDAILLES.get(p.plek, f"{p.plek}.")
    return f"{teken} **{p.team}**: {p.tekst()}"


def scorebord_tekst(plekken: Sequence[Plek], recent: Sequence[Afvinking], eind: bool = False) -> str:
    """Beschrijving van het scorebord-embed. Kort: Patrick leest Discord op mobiel."""
    if not plekken:
        return "Nog geen teams."
    regels = [plek_regel(p) for p in plekken]
    if eind:
        winnaars = [p.team for p in plekken if p.plek == 1]
        if winnaars and (plekken[0].vakjes or plekken[0].lijnen):
            regels.insert(0, f"🏆 Gewonnen door **{' en '.join(winnaars)}**!\n")
        toppers = [f"{p.team}: {p.topper} ({p.drops} drops)" for p in plekken if p.topper]
        if toppers:
            regels += ["", "**Meeste drops per team**", *toppers]
        return "\n".join(regels)
    if recent:
        regels += ["", "**Laatst afgevinkt**"]
        for a in recent:
            wat = a.item if a.item and a.item.lower() != a.tegelnaam.lower() else a.tegelnaam
            regels.append(f"• {wat} (tegel {a.tegel}) · {a.team} · {a.naam}")
    return "\n".join(regels)[:4000]


def uitslag_json(plekken: Iterable[Plek]) -> list[dict[str, Any]]:
    """Eindstand om te bewaren in `bingos.uitslag` (de geschiedenis blijft kloppen als teams later wijzigen)."""
    return [{"plek": p.plek, "team": p.team, "vakjes": p.vakjes, "totaal": p.totaal, "lijnen": p.lijnen,
             "vol": p.vol, "drops": p.drops, "topper": p.topper} for p in plekken]


def winnaar_tekst(uitslag: object) -> str:
    """'Team Rood (12/25 vakjes · 2 lijnen)' of 'geen winnaar' voor de geschiedenislijst."""
    if not isinstance(uitslag, list) or not uitslag:
        return "geen uitslag"
    eerste = [r for r in uitslag if isinstance(r, dict) and r.get("plek") == 1]
    if not eerste or not (eerste[0].get("vakjes") or eerste[0].get("lijnen")):
        return "geen winnaar"
    namen = " en ".join(str(r.get("team")) for r in eerste)
    r = eerste[0]
    lijnen = "1 lijn" if r.get("lijnen") == 1 else f"{r.get('lijnen', 0)} lijnen"
    return f"{namen} ({r.get('vakjes', 0)}/{r.get('totaal', 0)} vakjes · {lijnen})"
