"""Teamkanalen van de bingo in Discord aanmaken, bijwerken en verwijderen.

Welke kanalen en rechten staat in `services/bingo_kanalen.py`. Bijwerken mag altijd opnieuw: wat er al is
blijft staan, ontbrekende kanalen komen erbij en de rechten volgen de teamindeling.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from typing import TYPE_CHECKING, Any

import discord

from src.services.bingo_engine import Team
from src.services.bingo_kanalen import NODIG, SOORTEN, kanaalnamen, ontbrekende_rechten, rechten, staffrol_ids

if TYPE_CHECKING:
    from src.services.instellingen import Instellingen

log = logging.getLogger(__name__)

HERNOEM_GEDULD = 15  # seconden; Discord staat maar twee naamswijzigingen per kanaal per 10 minuten toe
Rechten = dict[Any, discord.PermissionOverwrite]


def _staffrollen(guild: discord.Guild, inst: Instellingen, teamrollen: set[str]) -> list[discord.Role]:
    """Staffrollen vanaf de drempel. Teamrollen tellen nooit mee, ook niet als ze hoog in de lijst staan."""
    def van_bots(r: discord.Role) -> bool:
        return r.managed or (bool(r.members) and all(m.bot for m in r.members))

    rollen = [{"id": r.id, "naam": r.name, "positie": r.position, "overslaan": r.is_default() or van_bots(r)}
              for r in guild.roles]
    ids = staffrol_ids(rollen, inst.bingo_staff_vanaf_rol)
    if not ids:
        raise RuntimeError("de staffrol is niet gevonden; kies hem in het dashboard bij stap Kanalen")
    return [r for r in guild.roles if r.id in ids and str(r.id) not in teamrollen]


async def _leden(guild: discord.Guild, team: Team) -> tuple[list[discord.Member], int]:
    """De teamleden die in de server zitten, en hoeveel er niet (meer) in zitten."""
    gevonden: list[discord.Member] = []
    weg = 0
    for discord_id in team.leden:
        lid = guild.get_member(int(discord_id))
        if lid is None:
            try:
                lid = await guild.fetch_member(int(discord_id))
            except discord.NotFound:
                weg += 1
                continue
        gevonden.append(lid)
    return gevonden, weg


def _overwrites(guild: discord.Guild, team: Team, leden: list[discord.Member], staff: list[discord.Role],
                elders: set[str], soort: str) -> Rechten:
    """`elders`: Discord-ID's die op de ledenlijst van een ander team staan."""
    mag = guild.me.guild_permissions

    def maak(wie: str) -> discord.PermissionOverwrite:
        # Discord weigert rechten die de bot zelf niet heeft; die volgen dan de standaard van de server.
        return discord.PermissionOverwrite(**{r: v for r, v in rechten(wie, soort).items() if getattr(mag, r)})

    uit: Rechten = {guild.default_role: maak("iedereen")}
    teamrol = guild.get_role(int(team.rol_id)) if team.rol_id else None
    if teamrol is not None and not teamrol.is_default():
        uit[teamrol] = maak("lid")
        # Wie naar een ander team is verhuisd maar deze teamrol nog heeft, kijkt niet meer mee (staff wel).
        uit.update({lid: maak("iedereen") for lid in teamrol.members
                    if str(lid.id) in elders and not any(rol in staff for rol in lid.roles)})
    uit.update({lid: maak("lid") for lid in leden})
    uit.update({rol: maak("staff") for rol in staff})
    uit[guild.me] = maak("bot")
    return uit


async def _zoek(guild: discord.Guild, kanaal_id: str | None) -> Any | None:
    """Het bestaande kanaal, of None als het is verwijderd. Andere fouten gaan omhoog (nooit dubbel maken)."""
    if not kanaal_id:
        return None
    kanaal = guild.get_channel(int(kanaal_id))
    if kanaal is None:
        try:
            kanaal = await guild.fetch_channel(int(kanaal_id))
        except discord.NotFound:
            return None
    return kanaal


def _zelfde(nu: Rechten, straks: Rechten) -> bool:
    return {t.id: o.pair() for t, o in nu.items()} == {t.id: o.pair() for t, o in straks.items()}


class TeamKanalen:
    def __init__(self, bot: Any) -> None:
        self.bot = bot
        self.slot = asyncio.Lock()  # ook voor het infobericht: beide schrijven `bingo_teams.kanalen`

    async def werk_bij(self, bingo_id: str, teams_uit_rijen: Any, inst: Instellingen, *,
                       alleen_bestaande: bool = False) -> str:
        """Maak wat ontbreekt en zet de rechten goed voor alle teams. Geeft een korte samenvatting.

        `alleen_bestaande`: na een andere indeling alleen teams die al kanalen hebben.
        Gaat het bij een team mis, dan gaan de andere teams door en volgt aan het eind één fout.
        """
        if inst.test_mode:
            raise RuntimeError("in testmodus maak ik geen teamkanalen; zet de testmodus eerst uit")
        guild = self.bot.guild()
        if guild is None or guild.me is None:
            raise RuntimeError("de Discord-server is niet gevonden")
        mist = ontbrekende_rechten({r: getattr(guild.me.guild_permissions, r) for r in NODIG})
        if mist:
            raise RuntimeError(f"de bot mist in Discord het recht: {', '.join(mist)}. "
                               "Zet dat aan bij Serverinstellingen > Rollen > de rol van de bot")
        nieuw = weg = aantal = 0
        fouten: list[str] = []
        async with self.slot:
            teams = list(await teams_uit_rijen(bingo_id))  # vers uit de database, binnen het slot
            staff = _staffrollen(guild, inst, {t.rol_id for t in teams if t.rol_id})
            for team in teams:
                if alleen_bestaande and not team.kanalen:
                    continue
                elders = {lid for t in teams if t.id != team.id for lid in t.leden} - set(team.leden)
                try:
                    leden, niet_in_server = await _leden(guild, team)
                    nieuw += await self._team(guild, team, leden, staff, elders)
                except Exception as fout:
                    log.exception("Teamkanalen van team %s mislukt", team.id)
                    fouten.append(f"team {team.naam} ({fout or type(fout).__name__})")
                    continue
                weg += niet_in_server
                aantal += 1
        tekst = f"Kanalen van {aantal} {'team' if aantal == 1 else 'teams'} staan goed ({nieuw} nieuw)."
        if weg:
            tekst += f" {weg} {'teamlid zit' if weg == 1 else 'teamleden zitten'} niet in de Discord-server."
        if fouten:
            raise RuntimeError(f"mislukt voor {', '.join(fouten)}. {tekst}")
        return tekst

    async def _team(self, guild: discord.Guild, team: Team, leden: list[discord.Member],
                    staff: list[discord.Role], elders: set[str]) -> int:
        reden = f"Bingo: team {team.naam}"
        namen = kanaalnamen(team)
        kanalen = dict(team.kanalen)
        hernoemen = bool(kanalen) and kanalen.get("naam") != team.naam
        nieuw = 0
        categorie: discord.CategoryChannel | None = None
        gelukt = True
        for soort in ("categorie", *SOORTEN):
            gewenst = _overwrites(guild, team, leden, staff, elders, soort)
            kanaal = await _zoek(guild, kanalen.get(soort))
            if kanaal is None:
                if soort == "categorie":
                    kanaal = await guild.create_category(namen[soort], overwrites=gewenst, reason=reden)
                elif soort == "spraak":
                    kanaal = await guild.create_voice_channel(namen[soort], category=categorie, overwrites=gewenst,
                                                              reason=reden)
                else:
                    kanaal = await guild.create_text_channel(namen[soort], category=categorie, overwrites=gewenst,
                                                             reason=reden)
                kanalen[soort] = str(kanaal.id)
                if soort == "info":
                    kanalen.pop("info_bericht", None)
                if not team.kanalen:
                    kanalen["naam"] = team.naam
                try:  # meteen bewaren, zodat een latere fout nooit tot dubbele kanalen leidt
                    await self.bot.repo.zet_team_kanalen(team.id, kanalen)
                except Exception:
                    with contextlib.suppress(discord.HTTPException):
                        await kanaal.delete(reason="Bingo: opslaan mislukt")
                    raise
                nieuw += 1
            else:
                if not _zelfde(kanaal.overwrites, gewenst):
                    await kanaal.edit(overwrites=gewenst, reason=reden)
                if hernoemen and kanaal.name != namen[soort]:
                    try:
                        await asyncio.wait_for(kanaal.edit(name=namen[soort], reason=reden), HERNOEM_GEDULD)
                    except TimeoutError:
                        gelukt = False  # grens van Discord; de volgende keer opnieuw
            if soort == "categorie":
                categorie = kanaal
        if hernoemen and gelukt:
            kanalen["naam"] = team.naam
            await self.bot.repo.zet_team_kanalen(team.id, kanalen)
        return nieuw

    async def verwijder(self, bingo_id: str, teams_uit_rijen: Any) -> str:
        """Verwijder alle teamkanalen van een bingo (staff bevestigt dit in het dashboard)."""
        guild = self.bot.guild()
        if guild is None:
            raise RuntimeError("de Discord-server is niet gevonden")
        aantal = 0
        async with self.slot:
            for team in await teams_uit_rijen(bingo_id):
                kanalen = dict(team.kanalen)
                for soort in (*SOORTEN, "categorie"):
                    kanaal = await _zoek(guild, kanalen.get(soort))
                    if kanaal is not None:
                        with contextlib.suppress(discord.NotFound):
                            await kanaal.delete(reason=f"Bingo: kanalen van team {team.naam} opgeruimd")
                        aantal += soort != "categorie"
                    if kanalen.pop(soort, None):
                        await self.bot.repo.zet_team_kanalen(team.id, kanalen)
                if team.kanalen:
                    await self.bot.repo.zet_team_kanalen(team.id, {})
        return f"{aantal} teamkanalen verwijderd."
