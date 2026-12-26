# ruff: noqa: E501 - een grap over twee regels leest slechter
"""Toon en woordgrappen voor felicitaties (99 en max). Puur.

Een felicitatie is de ene keer een plagende woordgrap op de skill, de andere keer gewoon aardig.
Welke het wordt ligt per speler en skill vast (`plagend`), zodat een nieuwe poging na een fout
dezelfde soort tekst geeft. De grappen zijn de vaste tekst (placeholder `{grap}`) en gaan als
voorbeeld van de humor mee naar Gemini. Niemand wordt getagd: `{wie}` is altijd de RSN.
"""

from __future__ import annotations

import zlib

GRAPPEN: dict[str, tuple[str, ...]] = {
    "attack": (
        "Gefeliciteerd {wie} met 99 Attack! Je bent vanaf nu echt een scherpe jongen. Jammer dat het alleen voor je wapen geldt.",
        "Gz {wie} met 99 Attack! Je bent vanaf nu echt een mes dat ook eindelijk raakt. De goblins in Lumbridge pakken hun koffers.",
        "Gefeliciteerd {wie} met 99 Attack! Je bent vanaf nu echt een aanvalskanon. Dik verdiend!",
    ),
    "strength": (
        "Gefeliciteerd {wie} met 99 Strength! Je bent vanaf nu echt een krachtpatser. Het potje augurken geeft zich al over.",
        "Gz {wie} met 99 Strength! Je bent vanaf nu echt een spierbundel. Jammer dat er boven de nek niks is meegetraind.",
        "Gefeliciteerd {wie} met 99 Strength! Je bent vanaf nu echt een beer van een speler. Sterk gedaan!",
    ),
    "defence": (
        "Gefeliciteerd {wie} met 99 Defence! Je bent vanaf nu echt een wandelende muur. Net zo spraakzaam ook.",
        "Gz {wie} met 99 Defence! Je bent vanaf nu echt een boksbal met diploma. Niemand liet zich zo lang slaan voor een cape.",
        "Gefeliciteerd {wie} met 99 Defence! Je bent vanaf nu echt een rots in de branding. Echt knap volgehouden!",
    ),
    "hitpoints": (
        "Gefeliciteerd {wie} met 99 Hitpoints! Je bent vanaf nu echt een taaie rakker. Zelfs de bosses worden moe van je.",
        "Gz {wie} met 99 Hitpoints! Je bent vanaf nu echt iemand met een heel groot hart. Jammer van het kleine beetje talent.",
        "Gefeliciteerd {wie} met 99 Hitpoints! Je bent vanaf nu echt een onverwoestbare. Lekker hoor!",
    ),
    "ranged": (
        "Gefeliciteerd {wie} met 99 Ranged! Je bent vanaf nu echt een scherpschutter. Van heel ver weg, want dichterbij durfde je niet.",
        "Gz {wie} met 99 Ranged! Je bent vanaf nu echt een pijl uit de boog. Alleen de snelheid ontbreekt nog.",
        "Gefeliciteerd {wie} met 99 Ranged! Je bent vanaf nu echt een echte Robin Hood van Gielinor. Raak!",
    ),
    "prayer": (
        "Gefeliciteerd {wie} met 99 Prayer! Je bent vanaf nu echt een heilige. Vooral je bank is nu heilig leeg.",
        "Gz {wie} met 99 Prayer! Je bent vanaf nu echt een botje-bij-botje miljonair. Zonder het miljonair.",
        "Gefeliciteerd {wie} met 99 Prayer! Je bent vanaf nu echt een zegen voor de clan. Amen en gz!",
    ),
    "magic": (
        "Gefeliciteerd {wie} met 99 Magic! Je bent vanaf nu echt een tovenaar. Je hebt je hele vrije tijd laten verdwijnen.",
        "Gz {wie} met 99 Magic! Je bent vanaf nu echt een High Alch-goeroe. Klik, klik, wijsheid.",
        "Gefeliciteerd {wie} met 99 Magic! Je bent vanaf nu echt een magiër om u tegen te zeggen. Betoverend gedaan!",
    ),
    "cooking": (
        "Gefeliciteerd {wie} met 99 Cooking! Je bent vanaf nu echt een chef. Van de brandweer mag je alleen niet meer alleen koken.",
        "Gz {wie} met 99 Cooking! Je bent vanaf nu echt een keukenprins. Met een spoor van aangebrande vis achter je.",
        "Gefeliciteerd {wie} met 99 Cooking! Je bent vanaf nu echt een meesterkok. Smakelijk gedaan!",
    ),
    "woodcutting": (
        "Gefeliciteerd {wie} met 99 Woodcutting! Je bent vanaf nu echt een houtkop. En dat bedoelen we als compliment. Grotendeels.",
        "Gz {wie} met 99 Woodcutting! Je bent vanaf nu echt de scherpste bijl in de schuur. De concurrentie was dan ook niet groot.",
        "Gefeliciteerd {wie} met 99 Woodcutting! Je bent vanaf nu echt een boswachter van formaat. Kei goed!",
    ),
    "fletching": (
        "Gefeliciteerd {wie} met 99 Fletching! Je bent vanaf nu echt een pijlsnelle speler. Alleen bij het fletchen dan.",
        "Gz {wie} met 99 Fletching! Je bent vanaf nu echt een knutselkoning met een bootlading onverkochte bogen.",
        "Gefeliciteerd {wie} met 99 Fletching! Je bent vanaf nu echt een vakman met scherpe punten. Mooi snijwerk!",
    ),
    "fishing": (
        "Gefeliciteerd {wie} met 99 Fishing! Je bent vanaf nu echt een vis op het droge. Ga eens douchen.",
        "Gz {wie} met 99 Fishing! Je bent vanaf nu echt een dobber met een cape. Net zo actief ook.",
        "Gefeliciteerd {wie} met 99 Fishing! Je bent vanaf nu echt een visserman van het zuiverste water. Dikke vangst!",
    ),
    "firemaking": (
        "Gefeliciteerd {wie} met 99 Firemaking! Je bent vanaf nu echt een heethoofd. Met de nutteloosste cape van het spel.",
        "Gz {wie} met 99 Firemaking! Je bent vanaf nu echt een pyromaan met diploma. Berg de lucifers op.",
        "Gefeliciteerd {wie} met 99 Firemaking! Je bent vanaf nu echt een vlammende speler. Je bent on fire!",
    ),
    "crafting": (
        "Gefeliciteerd {wie} met 99 Crafting! Je bent vanaf nu echt een knutselaar. De duurste van heel Gielinor.",
        "Gz {wie} met 99 Crafting! Je bent vanaf nu echt een geslepen type. Alleen je edelstenen dan.",
        "Gefeliciteerd {wie} met 99 Crafting! Je bent vanaf nu echt een parel van een vakman. Prachtig gedaan!",
    ),
    "smithing": (
        "Gefeliciteerd {wie} met 99 Smithing! Je bent vanaf nu echt een smid. Het ijzer was heet, jij iets minder.",
        "Gz {wie} met 99 Smithing! Je bent vanaf nu echt een held van staal. Met een portemonnee van lucht.",
        "Gefeliciteerd {wie} met 99 Smithing! Je bent vanaf nu echt een ijzersterke vakman. Goed gesmeed!",
    ),
    "mining": (
        "Gefeliciteerd {wie} met 99 Mining! Je bent vanaf nu echt een steengoede speler. Met een steen als beste vriend.",
        "Gz {wie} met 99 Mining! Je bent vanaf nu echt een mol. Pas op, dat felle licht heet de zon.",
        "Gefeliciteerd {wie} met 99 Mining! Je bent vanaf nu echt een goudmijn voor de clan. Steengoed gedaan!",
    ),
    "herblore": (
        "Gefeliciteerd {wie} met 99 Herblore! Je bent vanaf nu echt een wandelende apotheek. Alles mixen en niks overhouden.",
        "Gz {wie} met 99 Herblore! Je bent vanaf nu echt een kruidenvrouwtje. Het hoedje staat je prachtig.",
        "Gefeliciteerd {wie} met 99 Herblore! Je bent vanaf nu echt een meesterbrouwer. Proost op je cape!",
    ),
    "agility": (
        "Gefeliciteerd {wie} met 99 Agility! Je bent vanaf nu echt een hardloper die precies nergens is gekomen.",
        "Gz {wie} met 99 Agility! Je bent vanaf nu echt een dakduif. Al die rondjes en niks dan veren.",
        "Gefeliciteerd {wie} met 99 Agility! Je bent vanaf nu echt een lenige held. Soepel gedaan!",
    ),
    "thieving": (
        "Gefeliciteerd {wie} met 99 Thieving! Je bent vanaf nu echt een boef. Iedereen even de zakken controleren.",
        "Gz {wie} met 99 Thieving! Je bent vanaf nu echt een langvinger. Die cape is het enige wat je eerlijk hebt.",
        "Gefeliciteerd {wie} met 99 Thieving! Je bent vanaf nu echt een meesterdief. Je hebt onze harten gestolen!",
    ),
    "slayer": (
        "Gefeliciteerd {wie} met 99 Slayer! Je bent vanaf nu echt een moordgozer. Buiten Gielinor kennen ze je niet meer.",
        "Gz {wie} met 99 Slayer! Je bent vanaf nu echt een monsterlijke speler. Vooral 's ochtends.",
        "Gefeliciteerd {wie} met 99 Slayer! Je bent vanaf nu echt een beul van een speler. Moordprestatie!",
    ),
    "farming": (
        "Gefeliciteerd {wie} met 99 Farming! Je bent vanaf nu echt een boer. Met bijpassende tafelmanieren.",
        "Gz {wie} met 99 Farming! Je bent vanaf nu echt een kei in wachten tot onkruid groeit.",
        "Gefeliciteerd {wie} met 99 Farming! Je bent vanaf nu echt iemand met groene vingers. Je plukt de vruchten!",
    ),
    "runecrafting": (
        "Gefeliciteerd {wie} met 99 Runecraft! Je bent vanaf nu echt een essence-ezel. Heen, terug, heen, terug.",
        "Gz {wie} met 99 Runecraft! Je bent vanaf nu echt iemand zonder leven. Gecondoleerd en gefeliciteerd.",
        "Gefeliciteerd {wie} met 99 Runecraft! Je bent vanaf nu echt een runenmeester. Dit doen er maar weinig je na!",
    ),
    "hunter": (
        "Gefeliciteerd {wie} met 99 Hunter! Je bent vanaf nu echt een jager. De chinchompa's hebben een straatverbod aangevraagd.",
        "Gz {wie} met 99 Hunter! Je bent vanaf nu echt een valkuil. Vooral voor jezelf.",
        "Gefeliciteerd {wie} met 99 Hunter! Je bent vanaf nu echt een topjager. Je hebt hem te pakken!",
    ),
    "construction": (
        "Gefeliciteerd {wie} met 99 Construction! Je bent vanaf nu echt een bouwvakker. Fluiten kun je al, nu nog werken.",
        "Gz {wie} met 99 Construction! Je bent vanaf nu echt een huisjesmelker met een failliete butler.",
        "Gefeliciteerd {wie} met 99 Construction! Je bent vanaf nu echt een bouwmeester. Op jou kunnen we bouwen!",
    ),
}

# Voor een skill die hier nog niet in staat.
ALGEMEEN = (
    "Gefeliciteerd {wie} met 99 {skill}! Je bent vanaf nu echt een cape-drager met veel te veel vrije tijd.",
    "Gz {wie} met 99 {skill}! Je bent vanaf nu echt een baas. Dik verdiend!",
)

PLAGEND = (
    "plagend. De titel na \"je bent vanaf nu echt\" is een woordgrap op {skill} of op wat je bij die skill de hele "
    "tijd doet, met een vriendelijke sneer. Zit er een woord in de naam waar je iets mee kunt, speel daar dan mee.\n"
    "Zo'n soort grap bedoelen we (niet overschrijven, bedenk zelf iets anders): {grap}")
AARDIG = (
    "gewoon aardig. De titel na \"je bent vanaf nu echt\" is een leuke woordspeling op {skill} die als compliment "
    "bedoeld is, zonder geplaag.")


def _getal(*delen: str) -> int:
    return zlib.crc32(":".join(delen).encode())


def grap_99(skill: str, rsn: str) -> str:
    """Een woordgrap bij de skill, met `{wie}` en `{skill}` nog open. Per speler ligt vast welke."""
    keuze = GRAPPEN.get(skill, ALGEMEEN)
    return keuze[_getal("grap", rsn, skill) % len(keuze)]


def plagend(rsn: str, soort: str) -> bool:
    """Ongeveer de helft van de felicitaties plaagt, de andere helft is gewoon aardig."""
    return _getal("toon", rsn, soort) % 2 == 0
