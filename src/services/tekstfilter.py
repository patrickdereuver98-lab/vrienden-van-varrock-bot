"""Harde grens voor AI-teksten die de bot plaatst of als DM verstuurt. Puur.

Een verbod in de opdracht aan Gemini garandeert niets (26-12: `ai_stijl` verbood al grappen over
familie, en toch volgde "je eigen moeder vermoorden"). Daarom wordt elke AI-tekst hierop
nagekeken; bij een treffer gaat de vaste tekst. Bewust streng: een onterechte treffer kost
alleen een grap, een gemiste treffer staat in Discord.
"""

from __future__ import annotations

import re

_PATRONEN = (
    # geweld en dood
    r"\w*moord\w*", r"\w*dood\w*", r"doden", r"gedood", r"dodelijk\w*", r"sterven", r"sterft", r"wurg\w*", r"gewurgd",
    r"martel\w*", r"mishandel\w*", r"neerste\w+", r"neergesto\w+", r"neerschie\w+", r"neergesch\w+",
    r"in elkaar (?:ge)?sla(?:an|gen)", r"bloedbad", r"aanslag\w*", r"terroris\w*", r"ontvoer\w*", r"suïcid\w*",
    r"suicid\w*", r"kys", r"kill (?:je|jezelf|yourself)",
    # familie en relaties
    r"(?:schoon)?moeders?", r"(?:schoon)?vaders?", r"mama", r"mam", r"papa", r"ouders?", r"oma", r"opa",
    r"zus(?:je)?", r"broertje", r"kinderen", r"kindje", r"baby\w*", r"familie",
    r"je (?:eigen )?(?:broer|vrouw|man|vriend|vriendin|partner|ex|kind)",
    # seks
    r"seks\w*", r"sexy?", r"sexu\w+", r"neuk\w*", r"geneukt", r"geil\w*", r"orgasme\w*", r"klaarkomen", r"porno\w*",
    r"hoer(?:en)?", r"slet(?:ten)?", r"piemel\w*", r"penis", r"vagina", r"lul(?:len|letje)?", r"tiet(?:en|jes)?",
    r"borsten", r"billen", r"kont(?:je)?", r"in bed",
    # geestelijke gezondheid, ziekte, verslaving
    r"masochis\w*", r"sadis\w*", r"zelfpijn\w*", r"psychopa\w*", r"gestoord\w*", r"autis\w*", r"adhd",
    r"depressie\w*", r"drugs", r"coke", r"cocaïne", r"heroïne", r"wiet", r"dronken",
    # schelden
    r"kanker\w*", r"tyfus\w*", r"tering\w*", r"aids", r"kut\w*", r"mongool\w*", r"flikker\w*", r"neger\w*",
    r"nazi\w*", r"hitler", r"holocaust", r"debiel\w*", r"idioot\w*",
)

_ONGEPAST = re.compile(r"\b(?:" + "|".join(_PATRONEN) + r")\b", re.IGNORECASE)


def ongepast(tekst: str, toegestane_bron: str = "") -> list[str]:
    """De verboden woorden in `tekst`.

    Woorden die al in `toegestane_bron` staan (spelersnaam, eventtitel, tekst van staff)
    komen niet van de AI en tellen niet mee.
    """
    bron = toegestane_bron.casefold()
    return [w for w in (m.group(0) for m in _ONGEPAST.finditer(tekst)) if w.casefold() not in bron]
