"""Gemini-wrapper die korte clanberichtjes schrijft op basis van aangeleverde feiten.

- De opdrachten (prompts) staan als bewerkbare teksten `ai_*` in `bot_texts`, met de
  standaardversie in `src/gedeeld/teksten.json`; `ai_stijl` is de algemene schrijfstijl.
- Model: gemini-2.5-flash (instelbaar via GEMINI_MODEL), met een expliciete timeout.
- Bij een fout, timeout, lege of ongeldige uitvoer, of zonder key valt de bot terug op
  de vaste tekst. AI is dus altijd een extraatje, nooit een vereiste.
- Logt alleen functie, model, status en lengte; nooit keys of ruwe prompts.
- Elke aanroep gaat eerst langs het `AiBudget` (grens per dag en per minuut voor alle functies
  samen, instelbaar in het dashboard). Is het op, dan geldt hetzelfde als bij een fout.
"""

from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from src.services.ai_budget import AiBudget
from src.services.ai_voorbeelden import Voorbeeld, blok_voor, kies, tekst_blok
from src.services.event_engine import Stand, eenheid, formatteer_getal
from src.services.felicitaties import AARDIG, PLAGEND, grap_99, plagend
from src.services.osrs import metric_label
from src.services.teksten import PER_KEY, kies_versie, tekst_of_standaard, vul_in
from src.services.tekstfilter import ongepast

log = logging.getLogger(__name__)

STIJLGIDS = PER_KEY["ai_stijl"].standaard  # standaard; overschrijfbaar via de tekst `ai_stijl`
_COMMANDO = re.compile(r"(?<![\w<>/:.])/[a-z_]+")
_PLACEHOLDER_OVER = re.compile(r"\{\w+\}")
MAX_POGINGEN = 3  # elke poging telt mee in het AI-budget; daarna de vaste tekst
NIEUWE_POGING = "Je vorige tekst is afgekeurd. Schrijf een nieuwe, andere tekst die zich aan alle regels houdt."
MAX_TOKENS_MET_VOORBEELDEN = 900
MAX_WACHT = 65.0  # langer wachten op de minuutgrens heeft geen zin: dan maar zonder AI
DENKRUIMTE = 1024  # tokens


def commandos_in(tekst: str) -> set[str]:
    """Slash-commando's in een tekst (bv. {'/koppel', '/regels'})."""
    return set(_COMMANDO.findall(tekst))


@dataclass(frozen=True)
class Feiten99:
    rsn: str
    skill: str
    aantal_99s: int


@dataclass(frozen=True)
class FeitenMax:
    rsn: str
    aantal_99s: int


@dataclass(frozen=True)
class FeitenStand:
    type: str        # BOTW / SOTW / LOS
    titel: str
    metric: str
    stand: Stand
    eindstand: bool
    tijd_over: str | None = None  # bv. "nog 3 dagen"
    doel: int | None = None
    doel_winnaars: int | None = None


@dataclass(frozen=True)
class FeitenAankondiging:
    type: str        # BOTW / SOTW / LOS
    titel: str
    metric: str
    wens: str | None = None  # optionele wens van staff over toon of inhoud


AANKONDIGING_ZONDER_DOEL = (
    'Schrijf een korte, enthousiaste aankondiging (1 of 2 zinnen) voor het clanevent "{titel}". Er is geen boss, '
    "skill of ranglijst: schrijf niets over XP, kills of winnen. Noem geen datum of tijd.")


def _soort(type_: str) -> str:
    """Hoe een prompt het event noemt; een los event is geen BOTW of SOTW."""
    return "clanevent" if type_ == "LOS" else type_


def stand_tekst(f: FeitenStand, top: int = 10) -> str:
    """Deterministische weergave van de stand (gebruikt in embed én als AI-input)."""
    if not f.stand.regels:
        return "Nog niemand heeft voortgang geboekt."
    medailles = {1: "🥇", 2: "🥈", 3: "🥉"}
    regels = []
    for r in f.stand.regels[:top]:
        prefix = medailles.get(r.positie, f"{r.positie}.")
        regels.append(f"{prefix} {r.rsn} — {formatteer_getal(r.gained)} {eenheid(f.type, f.metric)}")
    return "\n".join(regels)


# ---------------------------------------------------------------------------
# Fallbacks (verzorgd, zonder AI)
# ---------------------------------------------------------------------------

def _vul_99(sjabloon: str, f: Feiten99) -> str:
    waarden = {"wie": f.rsn, "skill": metric_label(f.skill), "aantal_99s": f.aantal_99s}
    return vul_in(sjabloon, {**waarden, "grap": vul_in(grap_99(f.skill, f.rsn), waarden)})


def fallback_99(f: Feiten99, sjabloon: str | None = None) -> str:
    """Vaste felicitatie op basis van de (bewerkbare) tekst `felicitatie_99`; per speler en skill één versie."""
    return _vul_99(kies_versie(sjabloon or PER_KEY["felicitatie_99"].standaard, f"{f.rsn}:{f.skill}"), f)


def fallback_max(f: FeitenMax, sjabloon: str | None = None) -> str:
    """Vaste felicitatie op basis van de (bewerkbare) tekst `felicitatie_max`."""
    return vul_in(kies_versie(sjabloon or PER_KEY["felicitatie_max"].standaard, f"{f.rsn}:max"), {"wie": f.rsn})


def fallback_aankondiging(f: FeitenAankondiging) -> str:
    if not f.metric:
        return f"Er komt een nieuw clanevent aan: **{f.titel}**. Doe je mee?"
    doel = metric_label(f.metric)
    if eenheid(f.type, f.metric) == "kc":
        return f"Wie haalt de meeste **kills** op **{doel}**? Pak je gear en doe mee met {f.titel}!"
    return f"Wie pakt de meeste **XP** in **{doel}**? Doe mee met {f.titel} en grind er lekker op los!"


def fallback_stand(f: FeitenStand) -> str:
    doel = metric_label(f.metric)
    if f.eindstand and f.doel:
        gehaald = [r for r in f.stand.regels if r.gained >= f.doel]
        if f.doel_winnaars:
            gehaald = [r for r in gehaald if r.positie <= f.doel_winnaars]
        wat = f"{formatteer_getal(f.doel)} {eenheid(f.type, f.metric)} op {doel}"
        if not gehaald:
            return f"{f.titel} zit erop. Niemand heeft het doel van {wat} gehaald. Volgende keer beter!"
        namen = ", ".join(r.rsn for r in gehaald[:20])
        return f"{f.titel} zit erop! Het doel van {wat} is gehaald door {namen}. Gz!"
    if f.eindstand:
        if f.stand.winnaars:
            namen = " en ".join(w.rsn for w in f.stand.winnaars)
            score = formatteer_getal(f.stand.winnaars[0].gained)
            return (f"{f.titel} zit erop! {namen} wint met {score} {eenheid(f.type, f.metric)} op {doel}. "
                    "Gz, en bedankt allemaal voor het meedoen!")
        return f"{f.titel} zit erop, maar er is helaas geen voortgang gemeten op {doel}."
    if f.stand.winnaars:
        leider = f.stand.winnaars[0]
        extra = f" ({f.tijd_over})" if f.tijd_over else ""
        return (f"Tussenstand {f.titel}{extra}: {leider.rsn} gaat aan kop met "
                f"{formatteer_getal(leider.gained)} {eenheid(f.type, f.metric)} op {doel}. Wie haalt 'm nog in?")
    return f"Tussenstand {f.titel}: nog geen voortgang gemeten op {doel}. Tijd om te beginnen!"


# ---------------------------------------------------------------------------
# Writer
# ---------------------------------------------------------------------------

_NEP_MENTION = re.compile(r"<@!?([^\d>][^>]*)>")


def zonder_nep_mentions(tekst: str) -> str:
    """AI schrijft soms `<@Naam>`: dat is geen geldige Discord-mention en staat lelijk. Maak er de naam van."""
    return _NEP_MENTION.sub(r"\1", tekst)


_GROEPSPING = re.compile(r"@(?:everyone|here)\b|<@&\d+>")
_EIGEN_EMOJI = re.compile(r"<a?:(\w{2,32}):(\d+)>")
_EMOJI_NAAM = re.compile(r"(?<!<)(?<!<a)(?<!\d):(\w{2,32}):(?!\d)")


def zonder_groepspings(tekst: str) -> str:
    """Oude aankondigingen bevatten vaak @everyone; de AI mag dat nooit zelf in een bericht zetten."""
    return _GROEPSPING.sub("", tekst)


def herstel_emojis(tekst: str, server_emojis: Iterable[str]) -> str:
    """Laat server-emoji kloppen: Gemini verhaspelt soms het nummer of schrijft alleen `:naam:`.

    Bekend nummer of bekende naam → de echte emoji. Een onbekende `<:naam:id>` toont Discord als
    losse tekst, dus die valt weg. Zonder lijst (bot net gestart) blijft de tekst zoals hij is.
    """
    op_naam: dict[str, str] = {}
    op_id: dict[str, str] = {}
    for e in server_emojis:
        if m := _EIGEN_EMOJI.fullmatch(e):
            op_naam[m.group(1).lower()] = e
            op_id[m.group(2)] = e
    if not op_id:
        return tekst
    tekst = _EIGEN_EMOJI.sub(lambda m: op_id.get(m.group(2)) or op_naam.get(m.group(1).lower(), ""), tekst)
    return _EMOJI_NAAM.sub(lambda m: op_naam.get(m.group(1).lower(), m.group(0)), tekst)


OPTIES_PLEK = "[[OPTIES]]"
MAX_BERICHT = 1900      # grens van de kolom ai_concepten.tekst
MAX_STEMBERICHT = 1800  # laat ruimte voor de uitslag die er later onder komt


def met_opties(tekst: str, opties: str, maximum: int) -> str:
    """Zet de stemopties op de plek die Gemini aanwees, of onderaan als hij die vergat.

    De opties komen letterlijk uit het dashboard: elke optie hoort bij een reactie, dus die mag
    Gemini niet aanpassen. Past het niet, dan wordt alleen de tekst van Gemini korter.
    """
    # Somde Gemini de opties toch zelf op, dan gaan die regels weg: anders staan ze er dubbel.
    dubbel = {r.strip() for r in opties.splitlines() if r.strip()}
    tekst = "\n".join(r for r in tekst.splitlines() if r.strip() not in dubbel)
    voor, _, na = tekst.partition(OPTIES_PLEK)
    voor, na = voor.strip(), na.replace(OPTIES_PLEK, "").strip()
    opties = opties.strip()
    if not opties:
        return "\n\n".join(d for d in (voor, na) if d)[:maximum].rstrip()
    ruimte = max(0, maximum - len(opties) - 4)
    voor = voor[:ruimte].rstrip()
    na = na[:ruimte - len(voor)].rstrip()
    return "\n\n".join(d for d in (voor, opties, na) if d)[:maximum]


def splits_opties(vorige: str, opties: str) -> tuple[str, str]:
    """Haal de stemopties uit een eerdere versie: (tekst met OPTIES_PLEK, de opties zoals ze daar staan).

    Zo houdt herschrijven wat staff bij een optie typte. Mist er een optie, dan komt de oude lijst terug.
    """
    kop_of_optie = [r.strip() for r in opties.splitlines() if r.strip()]
    emoji = [r.split(" ", 1)[0] for r in kop_of_optie if not r.startswith("**")]
    regels = vorige.splitlines()
    plekken = [next((i for i, r in enumerate(regels) if r.strip().startswith(e)), None) for e in emoji]
    gevonden = [i for i in plekken if i is not None]
    if not gevonden:
        return vorige, opties
    begin, eind = min(gevonden), max(gevonden) + 1
    if begin and regels[begin - 1].strip() in kop_of_optie:  # de groepskop hoort erbij
        begin -= 1
    blok = "\n".join(regels[begin:eind]).strip()
    rest = "\n".join([*regels[:begin], OPTIES_PLEK, *regels[eind:]])
    return rest, blok if len(gevonden) == len(emoji) else opties


def _netjes(tekst: str) -> str:
    """Dubbele spaties en spaties aan regeleinden weg (blijven over als er iets is weggehaald)."""
    return re.sub(r"[ \t]+$", "", re.sub(r"(?<=\S) {2,}", " ", tekst), flags=re.M).strip()


class GeminiWriter:
    def __init__(self, api_key: str | None, model: str = "gemini-2.5-flash", timeout: float = 20.0,
                 client: Any | None = None, budget: AiBudget | None = None,
                 klok: Callable[[], datetime] | None = None) -> None:
        self.model = model
        self.timeout = timeout
        self._client = client
        self.budget = budget or AiBudget()
        self._klok = klok or (lambda: datetime.now(timezone.utc))
        self._budget_slot = asyncio.Lock()
        # Voor de bewaking: aantal geslaagde en mislukte aanroepen (sinds de start) en de laatste fout.
        self.gelukt = 0
        self.mislukt = 0
        self.laatste_fout: str | None = None
        # Voorbeelden en lessen van staff (tabel `ai_voorbeelden`); de bot ververst ze geregeld.
        self.voorbeelden: list[Voorbeeld] = []
        # Eigen emoji die de bot kan gebruiken (`<:naam:id>`); gevuld door de cog polls.
        self.server_emojis: list[str] = []
        if self._client is None and api_key:
            try:
                from google import genai
                self._client = genai.Client(api_key=api_key)
            except Exception as fout:  # pragma: no cover - afhankelijk van installatie
                log.warning("Gemini-client kon niet starten (%s); gebruik standaardteksten", type(fout).__name__)
                self._client = None

    @property
    def actief(self) -> bool:
        return self._client is not None

    def _fout(self, wat: str) -> None:
        self.mislukt += 1
        self.laatste_fout = wat

    async def _reserveer(self, functie: str) -> bool:
        """Boek een aanroep in het budget; wacht zo nodig even op de minuutgrens."""
        async with self._budget_slot:
            if self.budget.dag_op(self._klok()):
                log.info("AI %s model=%s status=dagbudget_op", functie, self.model)
                return False
            wacht = self.budget.wachttijd(self._klok())
            if wacht > MAX_WACHT:
                log.info("AI %s model=%s status=minuutgrens", functie, self.model)
                return False
            if wacht > 0:
                await asyncio.sleep(wacht)
            if not self.budget.neem(self._klok()):
                log.info("AI %s model=%s status=minuutgrens", functie, self.model)
                return False
            return True

    async def _genereer(self, functie: str, opdracht: str, stijl: str, max_tokens: int) -> str | None:
        if self._client is None:
            log.info("AI %s: overgeslagen (geen key), fallback gebruikt", functie)
            return None
        if not await self._reserveer(functie):
            return None
        try:
            from google.genai import types
            config = types.GenerateContentConfig(
                system_instruction=stijl,
                temperature=0.9,
                max_output_tokens=max_tokens,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            )
            antwoord = await asyncio.wait_for(
                self._client.aio.models.generate_content(model=self.model, contents=opdracht, config=config),
                timeout=self.timeout,
            )
            self.gelukt += 1
            tekst = (getattr(antwoord, "text", None) or "").strip().strip('"').strip()
            if not tekst:
                log.warning("AI %s model=%s status=leeg", functie, self.model)
                return None
            log.info("AI %s model=%s status=ok lengte=%d", functie, self.model, len(tekst))
            return tekst[:1900]
        except TimeoutError:
            log.warning("AI %s model=%s status=timeout", functie, self.model)
            self._fout("geen antwoord binnen de tijd (time-out)")
        except Exception as fout:
            log.warning("AI %s model=%s status=fout type=%s", functie, self.model, type(fout).__name__)
            self._fout(f"fout bij Google ({type(fout).__name__})")
        return None

    async def lees_afbeelding(self, functie: str, afbeelding: bytes, mime: str, opdracht: str,
                              max_tokens: int = 400, event_type: str | None = None) -> str | None:
        """Laat Gemini een afbeelding bekijken en JSON teruggeven. None bij geen key, fout of timeout.

        Wat er met het antwoord gebeurt, beslist de aanroeper deterministisch (zie bingo_engine).
        Lessen van staff voor deze functie (`ai_voorbeelden`, soort = functie) gaan mee in de opdracht.
        """
        lessen = blok_voor(self.voorbeelden, functie, event_type)
        if lessen:
            opdracht = f"{opdracht}\n\n{lessen}"
        if self._client is None:
            log.info("AI %s: overgeslagen (geen key)", functie)
            return None
        if not await self._reserveer(functie):
            return None
        try:
            from google.genai import types
            # Geen `thinking_budget=0`: Google stuurt 2.5-flash door naar 3.5-flash-lite en die weigert dat bij
            # afbeeldingen (400). Nadenken telt mee in de uitvoer, vandaar de extra ruimte.
            config = types.GenerateContentConfig(
                temperature=0.0,
                max_output_tokens=max_tokens + DENKRUIMTE,
                response_mime_type="application/json",
            )
            inhoud = [types.Part.from_bytes(data=afbeelding, mime_type=mime), opdracht]
            antwoord = await asyncio.wait_for(
                self._client.aio.models.generate_content(model=self.model, contents=inhoud, config=config),
                timeout=self.timeout * 2,
            )
            self.gelukt += 1
            tekst = (getattr(antwoord, "text", None) or "").strip()
            log.info("AI %s model=%s status=%s lengte=%d", functie, self.model, "ok" if tekst else "leeg", len(tekst))
            return tekst or None
        except TimeoutError:
            log.warning("AI %s model=%s status=timeout", functie, self.model)
            self._fout("geen antwoord binnen de tijd (time-out)")
        except Exception as fout:
            log.warning("AI %s model=%s status=fout type=%s code=%s uitleg=%s", functie, self.model,
                        type(fout).__name__, getattr(fout, "code", None), str(getattr(fout, "message", ""))[:200])
            self._fout(f"fout bij Google ({type(fout).__name__})")
        return None

    async def schrijf(self, soort: str, waarden: Mapping[str, object], fallback: str, *, ai: bool = True,
                      prompts: Mapping[str, str] | None = None, max_tokens: int = 250,
                      moet_bevatten: set[str] | frozenset[str] = frozenset(), extra: str | None = None,
                      event_type: str | None = None, voorbeelden: str | None = None,
                      toegestaan: frozenset[str] = frozenset()) -> str:
        """Schrijf bericht `soort` (prompt-tekst `ai_<soort>`) of geef `fallback` terug.

        Voorbeelden van staff voor deze soort (en dit event-type) gaan als few-shot mee;
        met `voorbeelden` geeft de aanroeper zelf een blok mee.

        `moet_bevatten`: teksten die letterlijk in het resultaat moeten staan (bv. commando's
        of een mention); ontbreekt er één, dan gaat de vaste tekst. Zo kan AI nooit
        belangrijke info weglaten. `toegestaan`: invulwoorden zoals `{wachtwoord}` die de bot later zelf invult.
        """
        if not ai or self._client is None:
            return fallback
        prompts = prompts or {}
        opdracht = vul_in(tekst_of_standaard(f"ai_{soort}", dict(prompts)), dict(waarden), limiet=6000)
        if extra:
            opdracht += "\n" + extra
        voorbeelden = voorbeelden or blok_voor(self.voorbeelden, soort, event_type)
        if voorbeelden:
            opdracht += "\n\n" + voorbeelden
            max_tokens = max(max_tokens, MAX_TOKENS_MET_VOORBEELDEN)  # de eigen stijl mag langer zijn
        stijl = tekst_of_standaard("ai_stijl", dict(prompts))
        # "bericht" is een concept dat staff eerst leest; de rest gaat direct de server of een DM in.
        bron = " ".join(str(v) for k, v in waarden.items() if k != "toon")
        poging = opdracht
        for _ in range(MAX_POGINGEN):
            tekst = await self._genereer(soort, poging, stijl, max_tokens)
            if tekst is None:  # geen budget of Gemini onbereikbaar: opnieuw proberen helpt niet
                return fallback
            tekst = _netjes(herstel_emojis(zonder_groepspings(zonder_nep_mentions(tekst)), self.server_emojis))
            fout = ongepast(tekst, bron) if soort != "bericht" else []
            ontbreekt = [m for m in moet_bevatten if m not in tekst]
            over = any(p not in toegestaan for p in _PLACEHOLDER_OVER.findall(tekst))
            if tekst and not (fout or ontbreekt or over):
                return tekst
            log.warning("AI %s status=afgekeurd (ongepast: %s; mist %d verplichte delen)",
                        soort, ", ".join(fout) or "nee", len(ontbreekt))
            poging = opdracht + "\n\n" + NIEUWE_POGING
            if fout:
                poging += f" Gebruik deze woorden niet: {', '.join(fout)}."
        return fallback

    # ------------------------------------------------------------------ per berichtsoort
    async def schrijf_99(self, f: Feiten99, sjabloon: str | None = None, ai: bool = True,
                         prompts: Mapping[str, str] | None = None) -> str:
        """Felicitatie zonder tag: de naam moet als gewone tekst in het bericht staan."""
        waarden = {"wie": f.rsn, "skill": metric_label(f.skill), "aantal_99s": f.aantal_99s,
                   "toon": _vul_99(PLAGEND if plagend(f.rsn, f.skill) else AARDIG, f)}
        tekst = await self.schrijf("99", waarden, fallback_99(f, sjabloon), ai=ai, prompts=prompts,
                                   moet_bevatten={f.rsn})
        return tekst.replace(f"@{f.rsn}", f.rsn)

    async def schrijf_max(self, f: FeitenMax, sjabloon: str | None = None, ai: bool = True,
                          prompts: Mapping[str, str] | None = None) -> str:
        tekst = await self.schrijf("max", {"wie": f.rsn}, fallback_max(f, sjabloon), ai=ai,
                                   prompts=prompts, max_tokens=400, moet_bevatten={f.rsn})
        return tekst.replace(f"@{f.rsn}", f.rsn)

    async def schrijf_stand(self, f: FeitenStand, ai: bool = True, prompts: Mapping[str, str] | None = None) -> str:
        waarden = {
            "type": _soort(f.type), "titel": f.titel, "doel": metric_label(f.metric),
            "eenheid": eenheid(f.type, f.metric),
            "tijd_over": f.tijd_over or "onbekend",
            "koplopers": ", ".join(w.rsn for w in f.stand.winnaars) or "nog niemand",
            "stand": stand_tekst(f, top=5),
        }
        # Met een doel ligt vast wie wint; tussenstanden staan alleen in het live bericht, zonder AI-tekst.
        if not f.eindstand or f.doel:
            return fallback_stand(f)
        return await self.schrijf("uitslag", waarden, fallback_stand(f), ai=ai, prompts=prompts, max_tokens=400,
                                  event_type=f.type)

    async def schrijf_welkom(self, tekst: str, naam: str, server: str, ai: bool = True,
                             prompts: Mapping[str, str] | None = None) -> str:
        """Persoonlijke versie van het (al ingevulde) welkomstbericht; commando's blijven verplicht."""
        return await self.schrijf("welkom", {"naam": naam, "server": server, "tekst": tekst}, tekst, ai=ai,
                                  prompts=prompts, max_tokens=400, moet_bevatten=commandos_in(tekst))

    async def schrijf_aankondiging(self, f: FeitenAankondiging, ai: bool = True,
                                   prompts: Mapping[str, str] | None = None) -> str:
        """Eventaankondiging (prompt `ai_aankondiging`), optioneel met een wens van de staff."""
        if not f.metric and not f.wens:
            # Alleen een titel is te weinig feiten voor Gemini: die zou er iets bij verzinnen.
            return fallback_aankondiging(f)
        waarden = {"type": _soort(f.type), "titel": f.titel, "doel": metric_label(f.metric),
                   "eenheid": "kills" if eenheid(f.type, f.metric) == "kc" else "XP"}
        extra = ("Wens van de staff voor toon of inhoud (volg die, maar verzin geen feiten, prijzen of "
                 f"regels die hier niet staan): {f.wens[:300]}") if f.wens else None
        if not f.metric:
            # De gewone opdracht gaat over een doel en "wie de meeste XP haalt, wint"; dat klopt hier niet.
            prompts = {**(prompts or {}), "ai_aankondiging": AANKONDIGING_ZONDER_DOEL}
        return await self.schrijf("aankondiging", waarden, fallback_aankondiging(f), ai=ai, prompts=prompts,
                                  max_tokens=300, extra=extra, event_type=f.type)

    async def schrijf_bericht(self, invoer: Mapping[str, Any], prompts: Mapping[str, str] | None = None, *,
                              templates: Iterable[Voorbeeld] = (), vorige: str | None = None) -> tuple[str, bool]:
        """Los bericht of stembericht uit het dashboard (prompt `ai_bericht`), voor een concept.

        `invoer` komt kant-en-klaar uit het dashboard (`domein/bericht.ts`): `feiten` voor Gemini,
        `opties_tekst` die letterlijk in een poll komt en `vaste_tekst` als terugval.
        Geeft ook terug of Gemini hem schreef.
        """
        opties = str(invoer.get("opties_tekst") or "")
        maximum = MAX_STEMBERICHT if opties else MAX_BERICHT
        vast = str(invoer.get("vaste_tekst") or "").removesuffix(opties)
        aanpassing = str(invoer.get("aanpassing") or "").strip()
        if aanpassing and vorige and opties:
            vorige, opties = splits_opties(vorige, opties)
        extra = []
        if opties:
            extra.append(f"Dit is een stembericht. Zet op een eigen regel precies {OPTIES_PLEK} waar de stemopties "
                         "moeten komen; de bot vult ze in, dus som ze zelf niet op. Leg kort uit dat je stemt door op "
                         f"het icoontje onder het bericht te klikken. Schrijf zelf hooguit "
                         f"{max(300, min(1200, maximum - len(opties) - 50))} tekens.")
        if aanpassing and vorige:
            extra.append(f"Dit is de vorige versie:\n---\n{vorige}\n---\nHerschrijf die. Wat de staff anders wil "
                         f"(verzin geen feiten erbij): {aanpassing[:500]}")
        behoud = frozenset(str(p) for p in invoer.get("behoud") or ())
        type_ = invoer.get("event_type") or None
        lijst = [*kies(self.voorbeelden, "aankondiging", type_, alle_types=True), *templates]
        tekst = await self.schrijf("bericht", {"feiten": invoer.get("feiten") or ""}, "", prompts=prompts,
                                   max_tokens=1200, extra="\n\n".join(extra) or None, voorbeelden=tekst_blok(lijst),
                                   moet_bevatten=behoud,
                                   toegestaan=behoud | frozenset(str(p) for p in invoer.get("toegestaan") or ()))
        if not tekst:
            return met_opties(vast, opties, maximum), False
        return met_opties(tekst, opties, maximum), True
