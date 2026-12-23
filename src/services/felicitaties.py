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
        "Gefeliciteerd {wie} met 99 Attack! Eindelijk raak je ook eens iets. De goblins in Lumbridge zijn gewaarschuwd.",
        "99 Attack voor {wie}! Vanaf nu is misslaan geen pech meer, maar gewoon jouw schuld.",
    ),
    "strength": (
        "Gz {wie} met 99 Strength! Sterk gedaan. Nu krijg je eindelijk zelf dat potje augurken open.",
        "99 Strength voor {wie}! Wat een spierballen. De muis had het er zwaarder mee dan jij.",
    ),
    "defence": (
        "Gz {wie} met 99 Defence! Er komt bijna niks meer doorheen, behalve onze grappen.",
        "99 Defence voor {wie}! Niemand laat zich zo lang in elkaar slaan voor een cape. Daar valt niks tegen in te brengen.",
    ),
    "hitpoints": (
        "Van harte gefeliciteerd {wie}, met 99 harten om precies te zijn! Nog meer Hitpoints om te verspillen aan bosses.",
        "99 Hitpoints voor {wie}! De enige skill die je haalt door met iets anders bezig te zijn, maar we doen gewoon alsof het knap is.",
    ),
    "ranged": (
        "Gz {wie} met 99 Ranged! Raak geschoten, en lekker vanaf een veilige afstand. Dichterbij komen durfde je toch al niet.",
        "99 Ranged voor {wie}! Doel bereikt. Over alle pijlen die ernaast gingen hebben we het niet.",
    ),
    "prayer": (
        "99 Prayer voor {wie}! Onze gebeden zijn verhoord, en je cash stack ruste in vrede.",
        "Gz {wie} met 99 Prayer! Al je geld letterlijk begraven, bot voor bot. Amen.",
    ),
    "magic": (
        "Gz {wie} met 99 Magic! Het knapste wat je hebt weggetoverd is je vrije tijd.",
        "99 Magic voor {wie}! Een eeuwigheid op High Alch klikken en ineens noemen ze je een tovenaar.",
    ),
    "cooking": (
        "Gz {wie} met 99 Cooking! Na een berg aangebrande vis mag je jezelf eindelijk chef noemen. Wij bestellen vanavond toch maar pizza.",
        "99 Cooking voor {wie}! Dat heb je lekker voor elkaar gebakken. Wat er onderweg is aangebrand blijft in de keuken.",
    ),
    "woodcutting": (
        "Gefeliciteerd {wie} met 99 Woodcutting! Het duurde even, maar jij bent dan ook niet de scherpste bijl in de schuur.",
        "99 Woodcutting voor {wie}! Je mag het bos weer uit. De bomen hadden je vast allang zien aankomen, in dat tempo.",
    ),
    "fletching": (
        "99 Fletching voor {wie}! Nu heb je eindelijk meer pijlen op je boog dan smoesjes om niet mee te bossen.",
        "Gz {wie} met 99 Fletching! Serie aan, af en toe klikken, cape ophalen. Knap staaltje snijwerk hoor.",
    ),
    "fishing": (
        "Gz {wie} met 99 Fishing! Al die uren naar het water staren en nu heb je eindelijk iets aan de haak: een cape.",
        "99 Fishing voor {wie}! Dikke vangst. Ga nu wel even douchen, we ruiken je tot in Varrock.",
    ),
    "firemaking": (
        "99 Firemaking voor {wie}! Al je tijd in rook opgegaan en er nog een cape voor krijgen ook.",
        "Gz {wie} met 99 Firemaking! In vuur en vlam voor de nutteloosste skill van het spel. Daar worden wij warm van.",
    ),
    "crafting": (
        "Gz {wie} met 99 Crafting! Zo'n duur knutselclubje zie je zelden.",
        "99 Crafting voor {wie}! Een parel van een prestatie. Geslepen hoor.",
    ),
    "smithing": (
        "Gz {wie} met 99 Smithing! Je moet het ijzer smeden als het heet is, maar in jouw tempo was het al drie keer afgekoeld.",
        "99 Smithing voor {wie}! IJzersterk gedaan. Het aambeeld is blij dat het voorbij is.",
    ),
    "mining": (
        "99 Mining voor {wie}! Je mag weer naar boven. Dat felle licht heet de zon.",
        "Gz {wie} met 99 Mining! Zo lang tegen een steen staan slaan, en de steen was nog de slimste van de twee.",
    ),
    "herblore": (
        "99 Herblore voor {wie}! Je hebt er een potje van gemaakt, en voor deze ene keer is dat een compliment.",
        "Gz {wie} met 99 Herblore! Je bank is leeg, maar je kruidenrek is eindelijk op orde.",
    ),
    "agility": (
        "99 Agility voor {wie}! Al die rondjes gerend en je staat nog steeds precies waar je begon.",
        "Gz {wie} met 99 Agility! Soepel hoor. Hoe vaak je van dat dak bent gevallen vertellen we niet door.",
    ),
    "thieving": (
        "Gz {wie} met 99 Thieving! Knap gejat. Kan iedereen even zijn zakken controleren?",
        "99 Thieving voor {wie}! Die cape heb je eerlijk verdiend. Dat is dan voor het eerst.",
    ),
    "slayer": (
        "Gz {wie} met 99 Slayer! Een moordprestatie. De monsters van Gielinor hebben een dagje vrij gevraagd.",
        "99 Slayer voor {wie}! Task volbracht. Je kunt nu weer kennismaken met de buitenwereld.",
    ),
    "farming": (
        "Gz {wie} met 99 Farming! Na al die herb runs pluk je er eindelijk de vruchten van.",
        "99 Farming voor {wie}! Veel boerenverstand kwam er niet bij kijken, wel een hele berg compost.",
    ),
    "runecrafting": (
        "99 Runecraft voor {wie}! Gefeliciteerd, en ook een beetje gecondoleerd met je vrije tijd.",
        "Gz {wie} met 99 Runecraft! Wie dit vrijwillig doet, heeft essence waar bij anderen de hersens zitten.",
    ),
    "hunter": (
        "99 Hunter voor {wie}! Je hebt hem eindelijk te pakken. De chinchompa's vragen of het nu klaar is.",
        "Gz {wie} met 99 Hunter! Zoveel vallen gezet, en er zelf vast ook een paar keer ingestapt.",
    ),
    "construction": (
        "Gz {wie} met 99 Construction! Steeds hetzelfde meubel gebouwd en weer gesloopt. De butler heeft ontslag genomen.",
        "99 Construction voor {wie}! Op jou kunnen we bouwen. Op je bankrekening niet meer.",
    ),
}

# Voor een skill die hier nog niet in staat.
ALGEMEEN = (
    "Gz {wie} met 99 {skill}! Het duurde even, maar we wisten dat je er ooit zou komen. Nou ja, we hoopten het.",
    "99 {skill} voor {wie}! Een cape erbij en een hoop vrije tijd minder. Goede ruil toch?",
)

PLAGEND = (
    "plagend. Maak een woordgrap op {skill} of op wat je bij die skill de hele tijd doet, en geef {wie} een "
    "vriendelijke sneer (traag, onhandig, te veel vrije tijd). Zit er een woord in de naam waar je iets mee kunt, "
    "speel daar dan mee. Sluit niet braaf af met een compliment.\n"
    "Zo'n soort grap bedoelen we (niet overschrijven, bedenk zelf iets anders): {grap}")
AARDIG = (
    "gewoon aardig. Feliciteer {wie} hartelijk en laat merken dat het echt goed gedaan is. Een kleine woordspeling "
    "op {skill} mag, maar geen geplaag.")


def _getal(*delen: str) -> int:
    return zlib.crc32(":".join(delen).encode())


def grap_99(skill: str, rsn: str) -> str:
    """Een woordgrap bij de skill, met `{wie}` en `{skill}` nog open. Per speler ligt vast welke."""
    keuze = GRAPPEN.get(skill, ALGEMEEN)
    return keuze[_getal("grap", rsn, skill) % len(keuze)]


def plagend(rsn: str, soort: str) -> bool:
    """Ongeveer de helft van de felicitaties plaagt, de andere helft is gewoon aardig."""
    return _getal("toon", rsn, soort) % 2 == 0
