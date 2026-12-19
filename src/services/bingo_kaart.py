"""Tekent een bingokaart als PNG (Pillow). Puur: krijgt alle gegevens en iconen aangereikt."""

from __future__ import annotations

import io
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from PIL import Image, ImageDraw, ImageFont

from src.services.bingo_engine import TegelStand, Vakje, Voortgang

GOUD = (201, 162, 39)
ACHTERGROND = (17, 19, 24)
VAKJE = (30, 34, 43)
RAND = (52, 58, 71)
TEKST = (232, 234, 240)
TEKST_2 = (150, 157, 172)
GROEN = (34, 160, 96)
VAK_PIL = (22, 25, 32)

VAK, MARGE, KOP, VOET = 170, 10, 104, 40


@dataclass(frozen=True)
class KaartInfo:
    titel: str
    team: str
    grootte: int
    vakjes: Sequence[Vakje]
    standen: Mapping[int, TegelStand]   # positie → stand van die tegel voor dit team
    voortgang: Voortgang
    kop: bool = False                   # achtergrond heeft een kopregel (bv. BINGO) boven de tegels


def _font(grootte: int) -> ImageFont.ImageFont | ImageFont.FreeTypeFont:
    return ImageFont.load_default(size=grootte)


def _breek(tekst: str, font, breedte: int, teken: ImageDraw.ImageDraw, max_regels: int = 3) -> list[str]:
    regels: list[str] = []
    huidig = ""
    for woord in tekst.split():
        poging = f"{huidig} {woord}".strip()
        if teken.textlength(poging, font=font) <= breedte or not huidig:
            huidig = poging
        else:
            regels.append(huidig)
            huidig = woord
    if huidig:
        regels.append(huidig)
    if len(regels) > max_regels:
        regels = regels[:max_regels]
        regels[-1] = regels[-1].rstrip(".") + "…"
    return regels


def _icoon(data: bytes | None, maat: int) -> Image.Image | None:
    if not data:
        return None
    try:
        img = Image.open(io.BytesIO(data)).convert("RGBA")
    except Exception:
        return None
    schaal = min(maat / img.width, maat / img.height)
    if schaal > 1:  # kleine wiki-iconen scherp opschalen
        factor = max(1, int(schaal))
        img = img.resize((img.width * factor, img.height * factor), Image.Resampling.NEAREST)
    img.thumbnail((maat, maat), Image.Resampling.LANCZOS)
    return img


def _vinkje(teken: ImageDraw.ImageDraw, x: int, y: int, maat: int) -> None:
    teken.ellipse((x, y, x + maat, y + maat), fill=GROEN)
    punten = [(x + maat * 0.27, y + maat * 0.52), (x + maat * 0.44, y + maat * 0.68),
              (x + maat * 0.74, y + maat * 0.34)]
    teken.line(punten, fill=(255, 255, 255), width=max(2, maat // 9), joint="curve")


def _pil(teken: ImageDraw.ImageDraw, tekst: str, rechts: int, onder: int, font, vul, rand=None) -> None:
    """Klein label (bv. '2/3') met de rechteronderhoek op (rechts, onder)."""
    b = int(teken.textlength(tekst, font=font)) + 14
    h = 22
    teken.rounded_rectangle((rechts - b, onder - h, rechts, onder), radius=11, fill=vul, outline=rand, width=1)
    teken.text((rechts - b + 7, onder - h + 4), tekst, font=font, fill=TEKST)


def _kop(teken: ImageDraw.ImageDraw, info: KaartInfo, breedte: int) -> None:
    titel_f, sub_f = _font(30), _font(19)
    teken.rectangle((0, 0, breedte, 4), fill=GOUD)
    teken.text((MARGE + 4, 20), info.titel[:60], font=titel_f, fill=TEKST)
    teken.text((MARGE + 4, 62), f"Team {info.team}", font=sub_f, fill=GOUD)
    stand = info.voortgang.tekst()
    teken.text((breedte - MARGE - 4 - teken.textlength(stand, font=sub_f), 62), stand, font=sub_f, fill=TEKST_2)


VOETTEKST = "Plaats je screenshot in het bingokanaal; de bot vinkt het vakje af."


def _op_achtergrond(info: KaartInfo, achtergrond: bytes) -> bytes | None:
    """Kaart in de stijl van het geüploade plaatje: voortgang eroverheen getekend."""
    try:
        bron = Image.open(io.BytesIO(achtergrond)).convert("RGB")
    except Exception:
        return None
    n = info.grootte
    breedte = max(bron.width, 900)
    schaal = breedte / bron.width
    bron = bron.resize((breedte, max(1, round(bron.height * schaal))), Image.Resampling.LANCZOS)
    img = Image.new("RGB", (breedte, KOP + bron.height + VOET), ACHTERGROND)
    img.paste(bron, (0, KOP))
    laag = Image.new("RGBA", img.size, (0, 0, 0, 0))
    over = ImageDraw.Draw(laag)
    rijen = n + (1 if info.kop else 0)
    cel_b, cel_h = bron.width / n, bron.height / rijen
    cellen = {}
    for pos in range(n * n):
        r, k = divmod(pos, n)
        x0 = round(k * cel_b)
        y0 = KOP + round((r + (1 if info.kop else 0)) * cel_h)
        cellen[pos] = (x0, y0, round(x0 + cel_b), round(y0 + cel_h))
        stand = info.standen.get(pos)
        if stand and stand.af:
            over.rectangle(cellen[pos], fill=(34, 160, 96, 95), outline=(34, 160, 96, 255), width=4)
    img = Image.alpha_composite(img.convert("RGBA"), laag).convert("RGB")
    teken = ImageDraw.Draw(img)
    _kop(teken, info, breedte)
    klein_f = _font(15)
    maat = max(24, min(44, int(min(cel_b, cel_h) * 0.25)))
    for pos, (x0, y0, x1, y1) in cellen.items():
        stand = info.standen.get(pos)
        if stand is None:
            continue
        if stand.af:
            _vinkje(teken, x1 - maat - 6, y0 + 6, maat)
            wie = _breek(", ".join(stand.door), klein_f, int(cel_b) - 20, teken, 1)
            if wie:
                b = teken.textlength(wie[0], font=klein_f) + 14
                midden = (x0 + x1) / 2
                teken.rounded_rectangle((midden - b / 2, y1 - 30, midden + b / 2, y1 - 8), radius=10, fill=(16, 60, 38))
                teken.text((midden - b / 2 + 7, y1 - 27), wie[0], font=klein_f, fill=(200, 240, 215))
        elif stand.nodig > 1 and stand.gehaald:
            _pil(teken, stand.tekst(), x1 - 6, y1 - 6, klein_f, (24, 28, 36), GOUD)
    teken.text((MARGE + 4, img.height - VOET + 10), VOETTEKST, font=_font(13), fill=TEKST_2)
    uit = io.BytesIO()
    img.save(uit, format="PNG")
    return uit.getvalue()


def teken_kaart(info: KaartInfo, iconen: Mapping[int, bytes] | None = None, achtergrond: bytes | None = None) -> bytes:
    """PNG-bytes van de kaart. `iconen`: positie → afbeelding (optioneel).

    Met een `achtergrond` (het geüploade kaartplaatje) tekent de bot de voortgang over dat plaatje,
    zodat de kaart in Discord eruitziet zoals de staff hem ontwierp.
    """
    if achtergrond:
        png = _op_achtergrond(info, achtergrond)
        if png:
            return png
    iconen = iconen or {}
    n = info.grootte
    breedte = MARGE + n * (VAK + MARGE)
    hoogte = KOP + n * (VAK + MARGE) + VOET
    img = Image.new("RGB", (breedte, hoogte), ACHTERGROND)
    teken = ImageDraw.Draw(img)

    naam_f, klein_f, nr_f = _font(16), _font(13), _font(13)
    _kop(teken, info, breedte)

    per_positie = {v.positie: v for v in info.vakjes}
    for pos in range(n * n):
        r, k = divmod(pos, n)
        x = MARGE + k * (VAK + MARGE)
        y = KOP + r * (VAK + MARGE)
        vakje = per_positie.get(pos)
        stand = info.standen.get(pos)
        af = bool(stand and stand.af)
        teken.rounded_rectangle((x, y, x + VAK, y + VAK), radius=12,
                                fill=(24, 52, 40) if af else VAKJE, outline=GROEN if af else RAND, width=2)
        teken.text((x + 9, y + 7), str(pos + 1), font=nr_f, fill=TEKST_2)
        if vakje is None:
            continue
        icoon = _icoon(iconen.get(pos), 64)
        regels = _breek(vakje.naam, naam_f, VAK - 16, teken, 3 if icoon is None else 2)
        if icoon is not None:
            img.paste(icoon, (x + (VAK - icoon.width) // 2, y + 18 + (64 - icoon.height) // 2), icoon)
            tekst_y = y + 92
        else:
            tekst_y = y + (VAK - len(regels) * 20) // 2
        for regel in regels:
            teken.text((x + (VAK - teken.textlength(regel, font=naam_f)) / 2, tekst_y), regel,
                       font=naam_f, fill=TEKST)
            tekst_y += 20
        if af and stand:
            _vinkje(teken, x + VAK - 36, y + 8, 28)
            wie = _breek(", ".join(stand.door), klein_f, VAK - 16, teken, 1)
            if wie:
                teken.text((x + (VAK - teken.textlength(wie[0], font=klein_f)) / 2, y + VAK - 22), wie[0],
                           font=klein_f, fill=(170, 230, 196))
        elif stand and stand.nodig > 1:
            _pil(teken, stand.tekst(), x + VAK - 6, y + 30, klein_f, VAK_PIL, GOUD if stand.gehaald else RAND)

    teken.text((MARGE + 4, hoogte - VOET + 10), VOETTEKST, font=klein_f, fill=TEKST_2)
    uit = io.BytesIO()
    img.save(uit, format="PNG")
    return uit.getvalue()


@dataclass(frozen=True)
class MiniKaart:
    """Eén team op het scorebord-plaatje."""
    team: str
    plek: int
    af: frozenset[int]
    tekst: str          # bv. '12/25 vakjes · 2 lijnen'


MINI_CEL, MINI_GAT, PANEEL_MARGE = 26, 4, 18
PLEK_KLEUR = {1: GOUD, 2: (192, 196, 206), 3: (184, 115, 51)}


def teken_overzicht(titel: str, grootte: int, teams: Sequence[MiniKaart], ondertitel: str = "") -> bytes:
    """Alle teams naast elkaar als minikaart (groen = af), voor het live scorebord in Discord."""
    n = max(1, grootte)
    raster = n * MINI_CEL + (n - 1) * MINI_GAT
    paneel_b = max(raster, 220) + 2 * PANEEL_MARGE
    paneel_h = 58 + raster + PANEEL_MARGE
    per_rij = max(1, min(4, len(teams) or 1))
    rijen = max(1, -(-len(teams) // per_rij))
    breedte = MARGE + per_rij * (paneel_b + MARGE)
    kop = 78
    hoogte = kop + rijen * (paneel_h + MARGE)
    img = Image.new("RGB", (breedte, hoogte), ACHTERGROND)
    teken = ImageDraw.Draw(img)
    teken.rectangle((0, 0, breedte, 4), fill=GOUD)
    teken.text((MARGE + 4, 16), titel[:60], font=_font(26), fill=TEKST)
    if ondertitel:
        teken.text((MARGE + 4, 50), ondertitel[:90], font=_font(15), fill=TEKST_2)
    naam_f, sub_f = _font(17), _font(13)
    for i, t in enumerate(teams):
        r, k = divmod(i, per_rij)
        x = MARGE + k * (paneel_b + MARGE)
        y = kop + r * (paneel_h + MARGE)
        kleur = PLEK_KLEUR.get(t.plek, RAND)
        teken.rounded_rectangle((x, y, x + paneel_b, y + paneel_h), radius=12, fill=VAKJE, outline=kleur,
                                width=2 if t.plek in PLEK_KLEUR else 1)
        kopje = _breek(f"{t.plek}. {t.team}", naam_f, paneel_b - 2 * PANEEL_MARGE, teken, 1)[0]
        teken.text((x + PANEEL_MARGE, y + 10), kopje, font=naam_f, fill=kleur if t.plek in PLEK_KLEUR else TEKST)
        teken.text((x + PANEEL_MARGE, y + 33), t.tekst[:40], font=sub_f, fill=TEKST_2)
        x0 = x + (paneel_b - raster) // 2
        y0 = y + 58
        for pos in range(n * n):
            rr, kk = divmod(pos, n)
            cx = x0 + kk * (MINI_CEL + MINI_GAT)
            cy = y0 + rr * (MINI_CEL + MINI_GAT)
            af = pos in t.af
            teken.rounded_rectangle((cx, cy, cx + MINI_CEL, cy + MINI_CEL), radius=5,
                                    fill=GROEN if af else VAK_PIL, outline=GROEN if af else RAND, width=1)
    uit = io.BytesIO()
    img.save(uit, format="PNG")
    return uit.getvalue()
