"""Items in een beloningsvenster herkennen aan hun icoon (template matching). Puur, zonder Discord.

Aanvulling op Gemini bij drop-events: Gemini mist soms kleine iconen (Verac's flail en brassard,
19-12) of kiest het verkeerde item (Ahrim's hood i.p.v. Dharok's helm). Deze module zoekt eerst
het venster van de Barrows-kist op (het kistplaatje links in het venster, op elke schaal) en
vergelijkt daarna alleen dáárbinnen elk itemicoon van de wiki. Buiten het venster zoeken we
bewust niet: spelers hebben vaak zelf Barrows-spullen in hun inventaris.

Vergelijken gebeurt op logaritmische schaal: dan maakt het niet uit of een speler zijn
helderheid laag heeft staan of met de GPU-plugin speelt. Het resultaat is alleen een lezing;
wat ermee gebeurt, beslist `drop_event_engine`.
"""

from __future__ import annotations

import io
import logging
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

log = logging.getLogger(__name__)

SJABLONEN = Path(__file__).with_name("sjablonen")

ZEKER = 0.90          # vanaf hier is een icoon herkend (op 1x en 2x haalt een echt item 0.93-0.997)
HINT = 0.65           # vanaf hier "lijkt op" (rare schaal, bv. telefoon: 0.69-0.75)
VOORSPRONG = 0.15     # zoveel moet het beste icoon boven het op één na beste op die plek uitkomen
KIST_DREMPEL = 0.45   # kistplaatje gevonden (echte kisten 0.55-1.0, andere screenshots tot 0.43)
MAX_PIXELS = 4096 * 4096

# Plek van de itemvakken t.o.v. de linkerbovenhoek van het kistplaatje, op 1x (765x503-client).
_GEBIED = (55, -50, 230, 135)   # links, boven, rechts, onder


@dataclass(frozen=True)
class IcoonVondst:
    naam: str
    score: float        # 0-1, hoe goed het icoon past
    voorsprong: float   # score min die van het best passende andere icoon op die plek
    x: int              # linksboven, in pixels van de screenshot
    y: int

    @property
    def zeker(self) -> bool:
        return self.score >= ZEKER and self.voorsprong >= VOORSPRONG


@dataclass(frozen=True)
class IcoonLezing:
    kist_gevonden: bool
    kist_score: float = 0.0
    schaal: float = 1.0
    vondsten: tuple[IcoonVondst, ...] = ()

    def zeker(self) -> tuple[IcoonVondst, ...]:
        return tuple(v for v in self.vondsten if v.zeker)

    def hints(self) -> tuple[IcoonVondst, ...]:
        return tuple(v for v in self.vondsten if not v.zeker)


def lezing_json(lezing: IcoonLezing) -> dict:
    """Voor `event_inzendingen.ai.iconen` (staff kan zien wat de icoon-check vond)."""
    return {
        "kist_gevonden": lezing.kist_gevonden, "kist_score": round(lezing.kist_score, 3),
        "schaal": round(lezing.schaal, 2),
        "vondsten": [{"naam": v.naam, "score": round(v.score, 3), "voorsprong": round(v.voorsprong, 3),
                      "x": v.x, "y": v.y} for v in lezing.vondsten],
    }


# ---------------------------------------------------------------------------
# Plaatjes inlezen
# ---------------------------------------------------------------------------

def _rgba(data: bytes) -> np.ndarray | None:
    """Bytes → RGBA-array (Pillow kan ook palet-PNG's met transparantie van de wiki)."""
    try:
        with Image.open(io.BytesIO(data)) as im:
            if im.width * im.height > MAX_PIXELS:
                return None
            return np.asarray(im.convert("RGBA"))
    except (OSError, ValueError, Image.DecompressionBombError):
        return None


def _log(beeld: np.ndarray) -> np.ndarray:
    return np.log1p(beeld.astype(np.float32))


def _grijs(rgb: np.ndarray) -> np.ndarray:
    return _log(cv2.cvtColor(np.ascontiguousarray(rgb), cv2.COLOR_RGB2GRAY))


@lru_cache(maxsize=4)
def _kist_sjabloon(naam: str = "barrows_kist.png") -> np.ndarray:
    data = (SJABLONEN / naam).read_bytes()
    beeld = _rgba(data)
    if beeld is None:
        raise ValueError(f"Sjabloon {naam} niet te lezen")
    return _grijs(beeld[:, :, :3])


@dataclass(frozen=True)
class _Icoon:
    naam: str
    beeld: np.ndarray   # log-kleur, h×w×3
    masker: np.ndarray  # 1 waar het icoon niet doorzichtig is, h×w×3


def _icoon(naam: str, data: bytes) -> _Icoon | None:
    rgba = _rgba(data)
    if rgba is None or rgba.shape[0] > 80 or rgba.shape[1] > 80:
        return None
    masker = (rgba[:, :, 3] > 127).astype(np.float32)
    ys, xs = np.nonzero(masker)
    if len(ys) < 30:
        return None
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1   # doorzichtige rand eraf
    m = masker[y0:y1, x0:x1]
    return _Icoon(naam, _log(rgba[y0:y1, x0:x1, :3]), cv2.merge([m, m, m]))


# ---------------------------------------------------------------------------
# Zoeken
# ---------------------------------------------------------------------------

def _match(beeld: np.ndarray, sjabloon: np.ndarray, masker: np.ndarray | None = None) -> np.ndarray:
    if beeld.shape[0] < sjabloon.shape[0] or beeld.shape[1] < sjabloon.shape[1]:
        return np.full((1, 1), -1.0, np.float32)
    r = cv2.matchTemplate(beeld, sjabloon, cv2.TM_CCOEFF_NORMED, mask=masker)
    r[~np.isfinite(r)] = -1.0   # vlakke stukken geven 0/0
    return r


def zoek_kist(grijs: np.ndarray) -> tuple[float, float, int, int]:
    """(score, schaal, x, y) van het kistplaatje. Eerst grof op kwart-resolutie, dan fijn."""
    sjabloon = _kist_sjabloon()
    klein = cv2.resize(sjabloon, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    beste = (-1.0, 1.0, 0, 0)
    for schaal in np.arange(0.6, 3.21, 0.05):
        f = 0.25 / schaal
        sm = cv2.resize(grijs, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
        _, mx, _, (x, y) = cv2.minMaxLoc(_match(sm, klein))
        if mx > beste[0]:
            beste = (mx, float(schaal), int(x / f), int(y / f))
    _, s0, x0, y0 = beste
    hoog, breed = sjabloon.shape
    fijn = (-1.0, s0, x0, y0)
    for schaal in np.arange(s0 - 0.06, s0 + 0.061, 0.01):
        if schaal <= 0.3:
            continue
        x1, y1 = max(0, int(x0 - 20 * s0)), max(0, int(y0 - 20 * s0))
        stuk = grijs[y1:int(y0 + (hoog + 40) * s0), x1:int(x0 + (breed + 40) * s0)]
        if stuk.size == 0:
            continue
        sm = cv2.resize(stuk, None, fx=1 / schaal, fy=1 / schaal, interpolation=cv2.INTER_AREA)
        _, mx, _, (x, y) = cv2.minMaxLoc(_match(sm, sjabloon))
        if mx > fijn[0]:
            fijn = (mx, float(schaal), int(x1 + x * schaal), int(y1 + y * schaal))
    return fijn if fijn[0] >= beste[0] - 0.05 else beste


def lees_iconen(screenshot: bytes, iconen: Mapping[str, bytes]) -> IcoonLezing:
    """Zoek de Barrows-kist en daarin de iconen uit `iconen` (itemnaam → png van de wiki)."""
    rgba = _rgba(screenshot)
    sjablonen = [i for naam, data in iconen.items() if (i := _icoon(naam, data)) is not None]
    if rgba is None or not sjablonen:
        return IcoonLezing(False)
    rgb = rgba[:, :, :3]
    score, schaal, kx, ky = zoek_kist(_grijs(rgb))
    if score < KIST_DREMPEL:
        return IcoonLezing(False, score, schaal)

    links, boven, rechts, onder = _GEBIED
    x0, y0 = max(0, int(kx + links * schaal)), max(0, int(ky + boven * schaal))
    x1, y1 = min(rgb.shape[1], int(kx + rechts * schaal)), min(rgb.shape[0], int(ky + onder * schaal))
    gebied = rgb[y0:y1, x0:x1]
    if gebied.shape[0] < 20 or gebied.shape[1] < 20:
        return IcoonLezing(False, score, schaal)

    # Per icoon de beste score op elke plek, op 1x gerekend. De client schaalt blokkerig óf vloeiend op;
    # voor dat laatste vergelijken we ook met een icoon dat dezelfde vervaging heeft gekregen.
    # De schaal van de kist is maar ongeveer, dus een paar schalen eromheen.
    # Per icoon de beste score op elke plek. `_Kaart` onthoudt hoe het stuk screenshot naar 1x is gebracht.
    kaarten: dict[str, _Kaart] = {}
    alle: dict[str, list[_Kaart]] = {}   # voor de voorsprong: de concurrent op élke schaal
    for stap, dx, dy, sm in _op_1x(gebied, schaal):
        for ic in sjablonen:
            for beeld in _varianten(ic, stap):
                k = _Kaart(_match(sm, beeld, ic.masker), stap, dx, dy)
                alle.setdefault(ic.naam, []).append(k)
                oud = kaarten.get(ic.naam)
                if oud is None or k.r.max() > oud.r.max():
                    kaarten[ic.naam] = k

    kandidaten: list[tuple[float, str, int, int]] = []
    for naam, k in kaarten.items():
        kaart = k.r.copy()
        for _ in range(4):   # hoogstens een paar keer hetzelfde item in één kist
            _, mx, _, (x, y) = cv2.minMaxLoc(kaart)
            if mx < HINT:
                break
            kandidaten.append((float(mx), naam, *k.naar_scherm(x, y, x0, y0)))
            cv2.rectangle(kaart, (x - 12, y - 12), (x + 12, y + 12), -1.0, -1)

    vondsten: list[IcoonVondst] = []
    bezet: list[tuple[int, int]] = []
    for mx, naam, px, py in sorted(kandidaten, reverse=True):
        if any(abs(px - bx) < 18 * schaal and abs(py - by) < 18 * schaal for bx, by in bezet):
            continue
        ander = max((k.rond(px, py, x0, y0) for n, ks in alle.items() if n != naam for k in ks), default=-1.0)
        vondsten.append(IcoonVondst(naam, mx, mx - max(ander, 0.0), px, py))
        bezet.append((px, py))
    return IcoonLezing(True, score, schaal, tuple(vondsten))


@dataclass(frozen=True)
class _Kaart:
    r: np.ndarray   # scores op 1x
    stap: float     # schaal van de screenshot
    dx: int         # beginpixel bij een heel-getal-schaal
    dy: int

    def naar_scherm(self, x: int, y: int, x0: int, y0: int) -> tuple[int, int]:
        return int(x0 + self.dx + x * self.stap), int(y0 + self.dy + y * self.stap)

    def rond(self, px: int, py: int, x0: int, y0: int, straal: int = 4) -> float:
        """Hoogste score in een klein vierkant rond schermpunt (px, py)."""
        x, y = int((px - x0 - self.dx) / self.stap), int((py - y0 - self.dy) / self.stap)
        stuk = self.r[max(0, y - straal):y + straal + 1, max(0, x - straal):x + straal + 1]
        return float(stuk.max()) if stuk.size else -1.0


def _op_1x(gebied: np.ndarray, schaal: float) -> list[tuple[float, int, int, np.ndarray]]:
    """Het zoekgebied terug naar 1x, voor elke schaal die we proberen: (schaal, dx, dy, log-beeld).

    Bij een heel getal (2x, 3x) nemen we elke k-de pixel, voor elke beginpixel: bij blokkerig
    opschalen geeft één daarvan precies het origineel terug (gemiddelden over een blok niet)."""
    uit: list[tuple[float, int, int, np.ndarray]] = []
    for stap in _schalen(schaal):
        k = round(stap)
        if stap == k and k >= 2:
            uit += [(stap, dx, dy, _log(gebied[dy::k, dx::k])) for dy in range(k) for dx in range(k)]
        elif stap == 1:
            uit.append((stap, 0, 0, _log(gebied)))
        else:
            uit.append((stap, 0, 0, _log(cv2.resize(gebied, None, fx=1 / stap, fy=1 / stap,
                                                    interpolation=cv2.INTER_AREA))))
    return uit


def _schalen(schaal: float) -> list[float]:
    """Schalen om de iconen op te proberen. Pixelkunst is gevoelig voor een paar procent verschil, en de
    client schaalt meestal precies 1x of een heel getal: dat proberen we dan zeker."""
    uit = {round(float(schaal * k), 3) for k in (0.96, 0.98, 1.0, 1.02, 1.04)}
    heel = round(schaal)
    if heel >= 1 and abs(schaal - heel) <= 0.12:
        uit.add(float(heel))
    if heel == 1 and abs(schaal - 1) <= 0.12:
        uit = {u for u in uit if abs(u - 1) > 0.015} | {1.0}
    return sorted(uit)


def _varianten(ic: _Icoon, schaal: float) -> list[np.ndarray]:
    """Het icoon zoals het er op 1x uitziet na blokkerig (= origineel) of vloeiend opschalen en terug."""
    if schaal < 1.15:
        return [ic.beeld]
    hoog, breed = ic.beeld.shape[:2]
    groot = cv2.resize(np.expm1(ic.beeld), (round(breed * schaal), round(hoog * schaal)),
                       interpolation=cv2.INTER_LINEAR)
    terug = cv2.resize(groot, (breed, hoog), interpolation=cv2.INTER_AREA)
    return [ic.beeld, _log(np.clip(terug, 0, 255))]


__all__ = ["HINT", "ZEKER", "IcoonLezing", "IcoonVondst", "lees_iconen", "lezing_json", "zoek_kist"]
