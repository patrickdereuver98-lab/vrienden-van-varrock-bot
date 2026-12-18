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
    return bool(tekst) and len(tekst) <= 8 and not any(t.isalnum() or t.isspace() for t in tekst)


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
