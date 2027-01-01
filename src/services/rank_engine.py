"""Tijd-gebaseerde rank-logica. Puur en deterministisch, zonder Discord-imports.

Uitgangspunten:
- Alleen ranks die deel uitmaken van de automatische ladder (`is_auto`) en geen
  eindpunt zijn, kunnen automatisch omhoog.
- Er wordt nooit automatisch gedowngraded.
- Speciale/eind-ranks (Templar, Nurse, Captain, ...) worden nooit aangeraakt.
- `skip_auto_rank_until_eligible` ("Te hoge rank"): geen actie tot de diensttijd
  de huidige rank voorbij is; daarna vervalt de vlag en gaat het normaal verder.
- `manual_override`: staff heeft de rank vastgezet, de bot doet niets.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, timedelta
from enum import Enum

# Staffranks deelt de bot nooit uit, ook niet als staff ze in het dashboard kiest. Tot en met Templar (diensttijd)
# en de achievement-ranks mag wel.
STAFFRANKS = frozenset({"Lieutenant", "Captain", "General", "Deputy owner", "Owner"})
# De Discord-rol van deze rank regelt de clan zelf: de bot geeft of verwijdert hem nooit en meldt er niets over.
HANDMATIGE_RANK = "Owner"


@dataclass(frozen=True)
class RankTier:
    name: str
    sort_order: int
    min_days: int | None
    is_auto: bool
    is_endpoint: bool
    discord_role_id: str | None = None


def is_handmatige_rol(rol_id: str | int | None, tiers: Iterable[RankTier]) -> bool:
    """Is dit de Discord-rol van de Owner? Ook als die per ongeluk ook aan een andere rank hangt."""
    return rol_id is not None and any(
        t.name == HANDMATIGE_RANK and str(t.discord_role_id) == str(rol_id) for t in tiers)


def is_staffrank(rank: str | None, rol_id: str | int | None, tiers: Iterable[RankTier]) -> bool:
    """Staffrank, of een rank waaraan per ongeluk de rol van een staffrank hangt."""
    return rank in STAFFRANKS or (rol_id is not None and any(
        t.name in STAFFRANKS and str(t.discord_role_id) == str(rol_id) for t in tiers))


@dataclass(frozen=True)
class LidRankInvoer:
    member_id: str
    current_rank: str | None
    joined_clan_at: date | None
    status: str = "actief"
    manual_override: bool = False
    skip_auto_rank_until_eligible: bool = False


class RankActie(str, Enum):
    PROMOVEREN = "promoveren"
    GEEN = "geen"
    VLAG_OPHEFFEN = "vlag_opheffen"  # 'Te hoge rank' is ingehaald, maar nog geen promotie


@dataclass(frozen=True)
class RankBesluit:
    member_id: str
    actie: RankActie
    van_rank: str | None
    naar_rank: str | None
    dagen_in_clan: int | None
    reden: str
    vlag_opheffen: bool = False


def dagen_in_clan(joined: date | None, vandaag: date) -> int | None:
    if joined is None:
        return None
    return max(0, (vandaag - joined).days)


def verdiende_rank(dagen: int, tiers: list[RankTier]) -> RankTier | None:
    """Hoogste automatische rank waar iemand met `dagen` diensttijd recht op heeft."""
    kandidaten = [t for t in tiers if t.is_auto and t.min_days is not None and t.min_days <= dagen]
    if not kandidaten:
        return None
    return max(kandidaten, key=lambda t: t.sort_order)


def volgende_rank(huidige: str | None, tiers: list[RankTier]) -> tuple[RankTier | None, int | None]:
    """Volgende automatische rank na `huidige` en het benodigde aantal dagen."""
    per_naam = {t.name: t for t in tiers}
    huidig = per_naam.get(huidige or "")
    if huidig is None or not huidig.is_auto or huidig.is_endpoint:
        return None, None
    hoger = sorted(
        (t for t in tiers if t.is_auto and t.sort_order > huidig.sort_order and t.min_days is not None),
        key=lambda t: t.sort_order,
    )
    if not hoger:
        return None, None
    return hoger[0], hoger[0].min_days


def beoordeel_lid(lid: LidRankInvoer, tiers: list[RankTier], vandaag: date) -> RankBesluit:
    """Bepaal of een lid automatisch een rank omhoog moet."""
    per_naam = {t.name: t for t in tiers}
    dagen = dagen_in_clan(lid.joined_clan_at, vandaag)

    def geen(reden: str) -> RankBesluit:
        return RankBesluit(lid.member_id, RankActie.GEEN, lid.current_rank, None, dagen, reden)

    if lid.status == "verlaten":
        return geen("lid heeft de clan verlaten")
    if lid.manual_override:
        return geen("rank handmatig vastgezet door staff")
    if dagen is None:
        return geen("join-datum onbekend")

    huidig = per_naam.get(lid.current_rank or "")
    if huidig is None:
        return geen(f"onbekende rank '{lid.current_rank}'")
    if huidig.is_endpoint or not huidig.is_auto:
        return geen(f"'{huidig.name}' is een eind- of speciale rank")

    doel = verdiende_rank(dagen, tiers)
    if doel is None or doel.sort_order <= huidig.sort_order:
        if lid.skip_auto_rank_until_eligible and doel is not None and doel.sort_order == huidig.sort_order:
            # Diensttijd heeft de (te hoge) rank precies ingehaald: vlag mag weg.
            return RankBesluit(
                lid.member_id, RankActie.VLAG_OPHEFFEN, huidig.name, None, dagen,
                "diensttijd past nu bij de huidige rank", vlag_opheffen=True,
            )
        if doel is not None and doel.sort_order < huidig.sort_order:
            return geen("rank is hoger dan diensttijd; nooit automatisch downgraden")
        return geen("nog niet genoeg dagen voor de volgende rank")

    return RankBesluit(
        lid.member_id, RankActie.PROMOVEREN, huidig.name, doel.name, dagen,
        f"{dagen} dagen in de clan (nodig voor {doel.name}: {doel.min_days})",
        vlag_opheffen=lid.skip_auto_rank_until_eligible,
    )


def verlaagd_in_wom(wom_rank: str | None, vorige_wom_rank: str | None, tiers: list[RankTier]) -> bool:
    """Heeft staff de rank in-game omlaag gezet sinds de vorige keer dat we keken?"""
    per_naam = {t.name: t for t in tiers}
    wom, vorig = per_naam.get(wom_rank or ""), per_naam.get(vorige_wom_rank or "")
    return wom is not None and vorig is not None and wom.sort_order < vorig.sort_order


def neem_wom_rank_over(huidige: str | None, wom_rank: str | None, vorige_wom_rank: str | None,
                       vastgezet: bool, wachten: bool, tiers: list[RankTier]) -> bool:
    """Moet de rank uit WOM de rank in de database vervangen? WOM is leidend: dat is de in-game rank.

    `vorige_wom_rank` is wat WOM de vorige keer zei (None = nog nooit gezien). Een wijziging in WOM
    telt meteen. Is WOM niet veranderd, dan volgt de database ook, behalve bij `wachten`: er staat een
    rank-up open of de rank is net aangepast, en in-game moet dan nog even bijtrekken.
    """
    per_naam = {t.name: t for t in tiers}
    wom, huidig = per_naam.get(wom_rank or ""), per_naam.get(huidige or "")
    if wom is None or wom_rank == huidige or vastgezet:
        return False
    if huidig is None or verlaagd_in_wom(wom_rank, vorige_wom_rank, tiers):
        return True
    if wom_rank != vorige_wom_rank and wom.sort_order > huidig.sort_order:
        return True
    return not wachten


def na_verlaging(member_id: str, tiers: list[RankTier], nieuw: str, dagen: int | None) -> tuple[list[str], list[str]]:
    """(te wissen, bezet): de "al gemeld"-sleutels van de ranks boven de nieuwe. Zelfde regels als `naVerlaging` in
    het dashboard. Al genoeg dagen voor een hogere rank: bezet, anders draait de bot de verlaging meteen terug."""
    doel = next((t for t in tiers if t.name == nieuw), None)
    hoger = [t for t in tiers if doel and t.sort_order > doel.sort_order]
    verdiend = {t.name for t in hoger if t.is_auto and t.min_days is not None and dagen is not None
                and t.min_days <= dagen}
    return ([rank_up_dedupe_sleutel(member_id, t.name) for t in hoger if t.name not in verdiend],
            [rank_up_dedupe_sleutel(member_id, t.name) for t in hoger if t.name in verdiend])


def rankup_gegeven(naar_rank: str | None, wom_rank: str | None, tiers: list[RankTier]) -> bool:
    """Heeft het lid deze rank-up volgens WOM in-game al (of zelfs een hogere rank)?"""
    per_naam = {t.name: t for t in tiers}
    naar, wom = per_naam.get(naar_rank or ""), per_naam.get(wom_rank or "")
    return naar is not None and wom is not None and wom.sort_order >= naar.sort_order


def rank_up_dedupe_sleutel(member_id: str, naar_rank: str) -> str:
    return f"rank_up:{member_id}:{naar_rank}"


def volgende_rankup(lid: LidRankInvoer, tiers: list[RankTier],
                    vandaag: date | None = None) -> tuple[RankTier, date] | None:
    """Volgende automatische rank van een lid en de datum waarop die verdiend is.

    Met `vandaag`: heeft iemand al genoeg dagen voor een nog hogere rank, dan die (de bot geeft
    meteen de hoogste verdiende rank, zie `beoordeel_lid`).
    Geeft None voor leden die de bot niet automatisch promoveert (vertrokken,
    handmatig vastgezet, onbekende join-datum, eind- of speciale rank, top van de ladder).
    """
    if lid.status == "verlaten" or lid.manual_override or lid.joined_clan_at is None:
        return None
    volgende, dagen = volgende_rank(lid.current_rank, tiers)
    if volgende is None or dagen is None:
        return None
    if vandaag is not None:
        verdiend = verdiende_rank(dagen_in_clan(lid.joined_clan_at, vandaag) or 0, tiers)
        if verdiend is not None and verdiend.sort_order > volgende.sort_order and verdiend.min_days is not None:
            volgende, dagen = verdiend, verdiend.min_days
    return volgende, lid.joined_clan_at + timedelta(days=dagen)


@dataclass(frozen=True)
class KomendeRankup:
    rsn: str
    huidige: str | None
    dagen_in_clan: int
    volgende: str
    datum: date
    dagen_tot: int


def komende_rankups(leden: list[tuple[str, LidRankInvoer]], tiers: list[RankTier], vandaag: date,
                    binnen_dagen: int | None = None, rank: str | None = None) -> list[KomendeRankup]:
    """Wie krijgt binnenkort een automatische rank-up? Gesorteerd op datum (eerstvolgende eerst).

    `binnen_dagen`: alleen rank-ups binnen zoveel dagen. `rank`: alleen leden met die huidige rank
    (hoofdletters maakt niet uit, begin van de naam is genoeg).
    """
    uit: list[KomendeRankup] = []
    for rsn, lid in leden:
        if lid.status == "verlaten":
            continue
        if rank and not (lid.current_rank or "").lower().startswith(rank.lower()):
            continue
        res = volgende_rankup(lid, tiers, vandaag)
        if res is None or lid.joined_clan_at is None:
            continue
        volgende, datum = res
        dagen_tot = max(0, (datum - vandaag).days)
        if binnen_dagen is not None and dagen_tot > binnen_dagen:
            continue
        uit.append(KomendeRankup(rsn, lid.current_rank, (vandaag - lid.joined_clan_at).days,
                                 volgende.name, datum, dagen_tot))
    return sorted(uit, key=lambda r: (r.datum, r.rsn.lower()))


def komende_rankups_tekst(regels: list[KomendeRankup], max_regels: int = 20) -> str:
    """Korte regels voor een embed, leesbaar op mobiel."""
    if not regels:
        return "Niemand in deze periode."
    def wanneer(r: KomendeRankup) -> str:
        if r.dagen_tot == 0:
            return "vandaag"
        if r.dagen_tot == 1:
            return "morgen"
        return f"over {r.dagen_tot} d"
    tekst = [f"**{r.rsn}** · {r.huidige or '?'} → {r.volgende} · {wanneer(r)}" for r in regels[:max_regels]]
    if len(regels) > max_regels:
        tekst.append(f"…en nog {len(regels) - max_regels}")
    return "\n".join(tekst)


# ---------------------------------------------------------------------------
# Rank-ups in #ranks: per dag een bericht, met wat nog openstaat erin meegeschoven
# ---------------------------------------------------------------------------

RANKUP_DAG_MAX_TEKENS = 4000  # embed-beschrijving mag 4096 tekens zijn
_MAANDEN = ("januari", "februari", "maart", "april", "mei", "juni", "juli",
            "augustus", "september", "oktober", "november", "december")


@dataclass(frozen=True)
class RankupRij:
    rsn: str
    van: str | None
    naar: str | None
    datum: date  # dag waarop de rank-up gemeld is
    tekst: str  # het blokje met de grap
    klaar: bool = False  # in-game toegekend


def rankup_bericht_tekst(rijen: list[RankupRij], bericht_datum: date,
                         max_tekens: int = RANKUP_DAG_MAX_TEKENS) -> tuple[str, str]:
    """Titel en tekst, nieuwste dag bovenaan. Rank-ups van de dag van het bericht krijgen hun hele blokje,
    meegeschoven oudere rank-ups één regel. Past het niet, dan een telling aan het eind."""
    open_ = sum(not r.klaar for r in rijen)
    titel = (f"⬆️ Nog {open_} rank-up{'' if open_ == 1 else 's'} open" if open_
             else "✅ Alle rank-ups toegekend")
    stukken: list[str] = []
    vorige: date | None = None
    for r in sorted(rijen, key=lambda r: r.datum, reverse=True):  # stabiel: binnen een dag zelfde volgorde
        vink = "✅ " if r.klaar else ""
        nieuw = r.datum == bericht_datum
        stuk = f"{vink}{r.tekst}" if nieuw else f"{vink}**{r.rsn}**: {r.van} → **{r.naar}**"
        if r.datum != vorige:
            stuk = f"{'' if vorige is None else chr(10)}__{r.datum.day} {_MAANDEN[r.datum.month - 1]}__\n{stuk}"
        elif nieuw:
            stuk = f"\n{stuk}"  # witregel tussen de blokjes
        vorige = r.datum
        stukken.append(stuk)
    uit: list[str] = []
    lengte = 0
    for i, stuk in enumerate(stukken):
        if lengte + len(stuk) + 1 > max_tekens - 60:
            uit.append(f"…en nog {len(stukken) - i} (zie het dashboard bij Ranks)")
            break
        uit.append(stuk)
        lengte += len(stuk) + 1
    return titel, "\n".join(uit)
