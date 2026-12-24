"""Het Wheel of Pets als bewegend plaatje (GIF). Alleen Pillow, geen Discord.

Discord kan geen echte animatie in een bericht afspelen die de bot live aanstuurt. Daarom maakt de
bot een GIF die één keer draait, uitloopt en op de gekozen pet blijft staan. De winnaar wordt vooraf
geloot (`wiel_engine.kies_pet`); het plaatje laat die uitkomst alleen zien.
"""

from __future__ import annotations

import io
import math
import random
from functools import lru_cache

from PIL import Image, ImageDraw, ImageFont

MAX_BRON_PIXELS = 40_000_000
MAAT = 480                 # breedte en hoogte in pixels
STRAAL = 224
DRAAI_MS = 9000            # zo lang draait het wiel
FRAME_MS = 80
RONDEN = 6                 # hele rondjes vóór het stoppen
EIND_MS = 60_000           # het laatste beeld blijft staan
KLEUREN = ((124, 29, 45), (201, 162, 39), (52, 73, 94), (39, 110, 85))
TEKSTKLEUR = ((255, 255, 255), (30, 20, 10), (255, 255, 255), (255, 255, 255))
ACHTERGROND = (30, 31, 34)
ICOON = 30


def draai_duur_s() -> float:
    """Zo lang na het plaatsen is de uitkomst te zien."""
    return DRAAI_MS / 1000


@lru_cache(maxsize=16)
def _font(grootte: int) -> ImageFont.FreeTypeFont:
    return ImageFont.load_default(size=grootte)


def _kleur(i: int, n: int) -> int:
    k = i % len(KLEUREN)
    # Het laatste vak grenst aan het eerste: nooit twee keer dezelfde kleur naast elkaar.
    return 1 if i == n - 1 and k == 0 and n > 1 else k


def _icoon(data: bytes, maat: int) -> Image.Image | None:
    try:
        beeld = Image.open(io.BytesIO(data)).convert("RGBA")
    except (OSError, ValueError, Image.DecompressionBombError):
        return None
    schaal = maat / max(beeld.size)
    return beeld.resize((max(1, round(beeld.width * schaal)), max(1, round(beeld.height * schaal))),
                        Image.Resampling.LANCZOS)


def _schijf(namen: list[str], iconen: dict[str, bytes]) -> Image.Image:
    """De draaiende schijf, met vak 0 gecentreerd op 'drie uur'."""
    n = len(namen)
    schaal = 2  # groter tekenen en verkleinen: gladde randen
    maat = MAAT * schaal
    midden, r = maat // 2, STRAAL * schaal
    beeld = Image.new("RGBA", (maat, maat), (0, 0, 0, 0))
    d = ImageDraw.Draw(beeld)
    hoek = 360 / n
    vak = (midden - r, midden - r, midden + r, midden + r)
    for i in range(n):
        if n == 1:
            d.ellipse(vak, fill=KLEUREN[0])
        else:
            d.pieslice(vak, (i - 0.5) * hoek, (i + 0.5) * hoek, fill=KLEUREN[_kleur(i, n)],
                       outline=(20, 20, 22), width=schaal)
    # Letters en iconen zo groot als er in het smalste leesbare deel van een vak past.
    hoogte = 2 * math.pi * r * 0.72 / n
    grootte = int(max(9 * schaal, min(22 * schaal, hoogte * 0.8)))
    icoon_maat = int(min(ICOON * schaal, hoogte * 1.05))
    font = _font(grootte)
    for i, naam in enumerate(namen):
        strook = Image.new("RGBA", (r, max(grootte * 2, icoon_maat)), (0, 0, 0, 0))
        s = ImageDraw.Draw(strook)
        rechts = r - 12 * schaal
        icoon = _icoon(iconen[naam], icoon_maat) if naam in iconen else None
        if icoon is not None:
            strook.alpha_composite(icoon, (rechts - icoon.width, (strook.height - icoon.height) // 2))
            rechts -= icoon_maat + 5 * schaal
        ruimte = rechts - 46 * schaal
        tekst = naam
        while len(tekst) > 1 and s.textlength(tekst, font=font) > ruimte:
            tekst = tekst[:-2].rstrip() + "…"
        s.text((rechts, strook.height // 2), tekst, font=font, anchor="rm", fill=TEKSTKLEUR[_kleur(i, n)])
        groot = Image.new("RGBA", (maat, maat), (0, 0, 0, 0))
        groot.paste(strook, (midden, midden - strook.height // 2))
        beeld.alpha_composite(groot.rotate(-i * hoek, resample=Image.Resampling.BICUBIC, center=(midden, midden)))
    return beeld.resize((MAAT, MAAT), Image.Resampling.LANCZOS)


def _lijst(frame: Image.Image) -> None:
    """Rand, as en wijzer: die staan stil."""
    d = ImageDraw.Draw(frame)
    m = MAAT // 2
    d.ellipse((m - STRAAL - 4, m - STRAAL - 4, m + STRAAL + 4, m + STRAAL + 4), outline=(232, 200, 90), width=7)
    d.ellipse((m - 34, m - 34, m + 34, m + 34), fill=(232, 200, 90), outline=(90, 60, 10), width=3)
    d.text((m, m), "VvV", font=_font(22), anchor="mm", fill=(70, 20, 30))
    punt = m + STRAAL - 26
    d.polygon([(punt, m), (MAAT - 2, m - 17), (MAAT - 2, m + 17)], fill=(255, 255, 255), outline=(20, 20, 22))


def _banner(frame: Image.Image, kop: str, naam: str, icoon: bytes | None) -> None:
    d = ImageDraw.Draw(frame)
    top, onder = MAAT // 2 + 62, MAAT // 2 + 178
    d.rounded_rectangle((40, top, MAAT - 40, onder), radius=16, fill=(20, 20, 22), outline=(232, 200, 90), width=4)
    d.text((MAAT // 2, top + 26), kop, font=_font(20), anchor="mm", fill=(232, 200, 90))
    grootte = 40
    while grootte > 16 and d.textlength(naam, font=_font(grootte)) > MAAT - 190:
        grootte -= 2
    plaatje = _icoon(icoon, 52) if icoon else None
    breedte = d.textlength(naam, font=_font(grootte)) + (plaatje.width + 14 if plaatje else 0)
    x = (MAAT - breedte) / 2
    if plaatje is not None:
        frame.paste(plaatje, (int(x), top + 74 - plaatje.height // 2), plaatje)
        x += plaatje.width + 14
    d.text((x, top + 74), naam, font=_font(grootte), anchor="lm", fill=(255, 255, 255))


def teken_gif(namen: list[str], winnaar: int, *, iconen: dict[str, bytes] | None = None,
              kop: str = "Nu op het wiel", zaad: str = "") -> bytes:
    """GIF die draait en stopt met `namen[winnaar]` bij de wijzer. Speelt één keer af."""
    if not namen or not 0 <= winnaar < len(namen):
        raise ValueError("Geen geldige pet voor het wiel")
    iconen = iconen or {}
    n = len(namen)
    hoek = 360 / n
    schijf = _schijf(namen, iconen)
    # Niet precies in het midden van het vak stoppen: dat oogt geregisseerd.
    speling = random.Random(zaad or namen[winnaar]).uniform(-0.35, 0.35) * hoek
    # PIL draait tegen de klok in; vak i staat op i*hoek met de klok mee.
    eind = winnaar * hoek + speling + RONDEN * 360
    aantal = DRAAI_MS // FRAME_MS

    def beeld(draai: float) -> Image.Image:
        frame = Image.new("RGB", (MAAT, MAAT), ACHTERGROND)
        gedraaid = schijf.rotate(draai % 360, resample=Image.Resampling.BILINEAR)
        frame.paste(gedraaid, (0, 0), gedraaid)
        _lijst(frame)
        return frame

    frames = [beeld(eind * (1 - (1 - k / aantal) ** 3.2)) for k in range(aantal + 1)]
    slot = frames[-1].copy()
    _banner(slot, kop, namen[winnaar], iconen.get(namen[winnaar]))
    frames.append(slot)
    # Eén palet voor alle beelden, anders flikkeren de kleuren.
    palet = slot.quantize(colors=48, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    klein = [f.quantize(palette=palet, dither=Image.Dither.NONE) for f in frames]
    duren = [FRAME_MS] * aantal + [600, EIND_MS]
    uit = io.BytesIO()
    klein[0].save(uit, format="GIF", save_all=True, append_images=klein[1:], duration=duren, disposal=1)
    return uit.getvalue()


def verklein(data: bytes, grens: int) -> tuple[bytes, str] | None:
    """Een te grote screenshot terugbrengen tot onder `grens` bytes, als JPEG. None = niet te lezen."""
    try:
        with Image.open(io.BytesIO(data)) as bron:
            if bron.width * bron.height > MAX_BRON_PIXELS:
                return None
            beeld = bron.convert("RGB")
    except (OSError, ValueError, Image.DecompressionBombError):
        return None
    for zijde in (2560, 1920, 1280):
        kopie = beeld.copy()
        kopie.thumbnail((zijde, zijde))
        uit = io.BytesIO()
        kopie.save(uit, "JPEG", quality=90)
        if uit.tell() <= grens:
            return uit.getvalue(), "image/jpeg"
    return None
