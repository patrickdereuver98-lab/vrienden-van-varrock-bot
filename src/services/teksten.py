"""Bewerkbare standaardteksten (welkom, regels, felicitaties, rank-ups). Puur.

Teksten staan in de tabel `bot_texts` en zijn via het dashboard aan te passen.
Ontbreekt een tekst of is hij leeg, dan gebruikt de bot de ingebouwde versie
hieronder. Placeholders schrijf je als `{naam}`; onbekende placeholders
blijven letterlijk staan, zodat een typfout nooit een crash geeft.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

MAX_LENGTE = 1900  # berichttekst: ruim onder de Discord-limiet van 2000 tekens
MAX_LENGTE_EMBED = 4000  # clanregels staan in een embed (limiet 4096)

_PLACEHOLDER = re.compile(r"\{(\w+)\}")


@dataclass(frozen=True)
class TekstDefinitie:
    key: str
    titel: str
    uitleg: str
    placeholders: tuple[str, ...]
    standaard: str


DEFINITIES: tuple[TekstDefinitie, ...] = (
    TekstDefinitie(
        "welkom_dm", "Welkomstbericht (DM)",
        "Gaat per DM naar elk nieuw lid. De clanregels komen er automatisch onder te staan.",
        ("mention", "naam", "server"),
        "Welkom bij Vrienden van Varrock, {naam}! 👋\n\n"
        "Leuk dat je er bent. Koppel eerst je OSRS-naam met `/koppel <rsn>` in de server, "
        "dan houdt de bot je rank, je 99's en je eventscores bij.\n\n"
        "Vragen? Stel ze gerust in de chat of tag iemand van staff.",
    ),
    TekstDefinitie(
        "welkom_kanaal", "Welkomstbericht (kanaal, als DM's dicht staan)",
        "Komt in het welkomstkanaal als de bot het nieuwe lid geen DM kan sturen.",
        ("mention", "naam", "server"),
        "Welkom {mention}! 👋 Je DM's staan dicht, dus zo dan: koppel je OSRS-naam met "
        "`/koppel <rsn>` en lees even de regels met `/regels`. Veel plezier in de clan!",
    ),
    TekstDefinitie(
        "clanregels", "Clanregels",
        "Staan onder het welkomstbericht en zijn op te vragen met /regels.",
        (),
        "1. Doe normaal en heb respect voor elkaar.\n"
        "2. Geen scams, lures of gebedel.\n"
        "3. Houd de chat gezellig; discussies los je in DM of met staff op.\n"
        "4. Koppel je OSRS-naam met `/koppel` zodat je rank klopt.\n"
        "5. Ranks gaan op diensttijd; vraag staff als iets niet klopt.",
    ),
    TekstDefinitie(
        "felicitatie_99", "Felicitatie 99 (zonder AI)",
        "Wordt gebruikt als AI-teksten uit staan of Gemini niet reageert.",
        ("wie", "skill", "aantal_99s"),
        "GZ {wie} met 99 {skill}! Die cape staat je goed. 🎉",
    ),
    TekstDefinitie(
        "felicitatie_max", "Felicitatie max (zonder AI)",
        "Wordt gebruikt als AI-teksten uit staan of Gemini niet reageert.",
        ("wie",),
        "🎉 MAX! {wie} heeft alle skills op 99 en mag de Max cape omhangen! "
        "Al die uren grinden hebben zich uitbetaald. Namens heel Vrienden van Varrock: "
        "enorm gefeliciteerd!",
    ),
    TekstDefinitie(
        "rankup", "Rank-up-melding (#ranks)",
        "Melding voor staff in #ranks als iemand genoeg dagen in de clan zit.",
        ("rsn", "wie", "dagen", "van", "naar"),
        "**{rsn}** {wie} zit nu **{dagen} dagen** in de clan en gaat van **{van}** naar **{naar}**.\n\n"
        "Staff: graag de rank ook in-game toekennen. ✅ = gedaan",
    ),
)

PER_KEY: dict[str, TekstDefinitie] = {d.key: d for d in DEFINITIES}


def tekst_of_standaard(key: str, opgeslagen: dict[str, str]) -> str:
    """De opgeslagen tekst, of de ingebouwde als die ontbreekt of leeg is."""
    waarde = (opgeslagen.get(key) or "").strip()
    return waarde or PER_KEY[key].standaard


def max_lengte(key: str) -> int:
    return MAX_LENGTE_EMBED if key == "clanregels" else MAX_LENGTE


def vul_in(sjabloon: str, waarden: dict[str, object], limiet: int = MAX_LENGTE) -> str:
    """Vervang `{naam}`-placeholders. Onbekende placeholders blijven staan."""
    def vervang(m: re.Match[str]) -> str:
        naam = m.group(1)
        return str(waarden[naam]) if naam in waarden and waarden[naam] is not None else m.group(0)

    return _PLACEHOLDER.sub(vervang, sjabloon)[:limiet]


def onbekende_placeholders(key: str, tekst: str) -> list[str]:
    """Placeholders in `tekst` die de bot voor deze tekst niet kent (voor het dashboard)."""
    bekend = set(PER_KEY[key].placeholders)
    gevonden = dict.fromkeys(_PLACEHOLDER.findall(tekst))
    return [p for p in gevonden if p not in bekend]

