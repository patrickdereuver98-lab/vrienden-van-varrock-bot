"""Polls en berichttemplates: puur, zonder Discord, zodat het los te testen is.

Een poll is een gewoon bericht waaronder de bot per optie alvast een reactie zet;
leden stemmen door op die reactie te klikken. Tellen = aantal reacties min die van de bot.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

MAX_OPTIES = 20  # Discord: maximaal 20 verschillende reacties per bericht
CIJFERS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"]

EIGEN_EMOJI = re.compile(r"^<a?:[A-Za-z0-9_]{2,32}:\d{15,22}>$")
_EIGEN_EMOJI_BEGIN = re.compile(r"^(<a?:[A-Za-z0-9_]{2,32}:\d{15,22}>)\s*(.*)$")
_CIJFERTOETS = re.compile("^[0-9#*]\ufe0f?\u20e3$")
VARIABELE = re.compile(r"\[([^\[\]\n]{1,60})\]")


class PollFout(ValueError):
    """Ongeldige poll-invoer; de tekst is geschikt om aan de gebruiker te tonen."""


@dataclass(frozen=True)
class Optie:
    emoji: str
    label: str


def is_emoji(tekst: str) -> bool:
    """Eigen server-emoji (<:naam:id>) of een gewone (unicode) emoji."""
    tekst = tekst.strip()
    if EIGEN_EMOJI.match(tekst):
        return True
    if _CIJFERTOETS.match(tekst) or tekst == "ℹ️":  # ℹ telt in Python als letter
        return True
    # Samengestelde emoji (🏴‍☠️, 👨‍👩‍👧‍👦, regiovlaggen) zijn tot 14 tekens lang; leestekens zijn geen emoji.
    return (0 < len(tekst) <= 14 and not any(t.isalnum() or t.isspace() for t in tekst)
            and any(ord(t) >= 0x2100 for t in tekst))


def _splits_emoji(optie: str) -> tuple[str | None, str]:
    """'<:x:1> Tekst' of '⚔️ Tekst' → (emoji, tekst); anders (None, optie)."""
    optie = optie.strip()
    m = _EIGEN_EMOJI_BEGIN.match(optie)
    if m:
        return m.group(1), m.group(2).strip()
    eerste, _, rest = optie.partition(" ")
    if rest and is_emoji(eerste):
        return eerste, rest.strip()
    return None, optie


def parse_poll(tekst: str) -> tuple[str, list[Optie]]:
    """'Vraag | optie 1 | optie 2' → vraag + opties. Een optie mag met een eigen emoji beginnen;
    anders krijgt hij een cijfer-emoji."""
    delen = [d.strip() for d in re.split(r"[|\n]", tekst or "") if d.strip()]
    if len(delen) < 3:
        raise PollFout("Geef een vraag en minstens 2 opties, gescheiden door |. "
                       "Bijvoorbeeld: Wat doen we? | Wintertodt | Tempoross")
    vraag, ruwe_opties = delen[0], delen[1:]
    if len(ruwe_opties) > len(CIJFERS):
        raise PollFout(f"Maximaal {len(CIJFERS)} opties.")
    opties: list[Optie] = []
    for i, ruw in enumerate(ruwe_opties):
        emoji, label = _splits_emoji(ruw)
        if not label:
            raise PollFout(f"Optie {i + 1} heeft geen tekst.")
        opties.append(Optie(emoji or CIJFERS[i], label[:80]))
    emojis = [o.emoji for o in opties]
    if len(set(emojis)) != len(emojis):
        raise PollFout("Twee opties hebben dezelfde emoji.")
    return vraag[:200], opties


def poll_tekst(vraag: str, opties: list[Optie]) -> str:
    regels = [f"📊 **{vraag}**", ""]
    regels += [f"{o.emoji} {o.label}" for o in opties]
    regels += ["", "Stem door op de emoji van jouw keuze te klikken."]
    return "\n".join(regels)


def variabelen(inhoud: str) -> list[str]:
    """Unieke [Variabelen] in volgorde van voorkomen."""
    gezien: list[str] = []
    for naam in VARIABELE.findall(inhoud):
        if naam not in gezien:
            gezien.append(naam)
    return gezien


def vul_in(inhoud: str, waarden: dict[str, str]) -> str:
    return VARIABELE.sub(lambda m: waarden.get(m.group(1), m.group(0)), inhoud)


def tel_stemmen(reacties: list[str], tellingen: dict[str, int], bot_reageerde: set[str]) -> dict[str, int]:
    """Stemmen per optie, in de volgorde van de poll; de reactie van de bot telt niet mee."""
    return {r: max(0, tellingen.get(r, 0) - (1 if r in bot_reageerde else 0)) for r in reacties}


def emoji_sleutel(tekst: str) -> str:
    """Vergelijkbare vorm: eigen emoji op id (naam en animatie kunnen verschillen), unicode zonder variantteken."""
    m = re.match(r"^<a?:[A-Za-z0-9_]+:(\d+)>$", tekst.strip())
    return m.group(1) if m else tekst.strip().replace("\ufe0f", "")


# ---------------------------------------------------------------------- uitslag van een stemevent
UITSLAG_KOP = "🏆 **Uitslag**"


@dataclass(frozen=True)
class Uitslag:
    totaal: int
    hoogste: int
    winnaars: list[Optie]


def bepaal_uitslag(opties: list[Optie], stemmen: dict[str, int]) -> Uitslag:
    """Winnaar(s) op meeste stemmen; bij gelijkspel allemaal, in de volgorde van het bericht."""
    per_optie = [(o, max(0, int(stemmen.get(o.emoji, 0)))) for o in opties]
    totaal = sum(n for _, n in per_optie)
    hoogste = max((n for _, n in per_optie), default=0)
    winnaars = [o for o, n in per_optie if n == hoogste] if hoogste else []
    return Uitslag(totaal, hoogste, winnaars)


def opties_uit(rij_opties: object, reacties: list[str]) -> list[Optie]:
    """Opties zoals ze bij een geplaatst bericht zijn opgeslagen; oude polls hebben alleen emoji's."""
    if isinstance(rij_opties, list) and rij_opties:
        return [Optie(str(o.get("emoji", "")), str(o.get("naam", "")))
                for o in rij_opties if isinstance(o, dict) and o.get("emoji")]
    return [Optie(r, "") for r in reacties]


def _stemmen(n: int) -> str:
    return "1 stem" if n == 1 else f"{n} stemmen"


def uitslag_regel(u: Uitslag) -> str:
    if not u.winnaars:
        raise PollFout("Er is nog niet gestemd.")
    namen = [f"{o.emoji} {o.label}".strip() for o in u.winnaars]
    if len(namen) == 1:
        return f"{UITSLAG_KOP}\n{namen[0]} wint met {_stemmen(u.hoogste)}."
    lijst = ", ".join(namen[:-1]) + f" en {namen[-1]}"
    return f"{UITSLAG_KOP}\nGelijkspel: {lijst} hebben elk {_stemmen(u.hoogste)}."


def met_uitslag(inhoud: str, regel: str, maximum: int = 2000) -> str:
    """Zet de uitslag onder het bericht; een eerdere uitslag wordt vervangen, zodat opnieuw tellen kan."""
    basis = inhoud.split(f"\n\n{UITSLAG_KOP}", 1)[0].rstrip()
    nieuw = f"{basis}\n\n{regel}"
    if len(nieuw) > maximum:
        raise PollFout(f"Met de uitslag erbij wordt het bericht {len(nieuw)} tekens; Discord staat er {maximum} toe.")
    return nieuw
