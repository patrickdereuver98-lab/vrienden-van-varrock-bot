"""De bot meldt donaties en uitkeringen zelf: nieuw donatiebericht, vorige weg, uitkering apart."""

import asyncio
from datetime import date, datetime, timezone
from types import SimpleNamespace

from src.cogs.clanpot import DONATIEBERICHT, Clanpot
from src.services.clanpot_engine import donatiebericht, uitkeringbericht

NU = datetime(2027, 1, 2, 14, 0, tzinfo=timezone.utc)


def test_teksten():
    laatste = [(date(2027, 1, 2), "eieren", 50_000_000), (date(2026, 12, 28), "Jan", 5_000_000)]
    assert donatiebericht(125_000_000, laatste) == (
        "💰 De waarde in de clanpot is **125M**.\n\nLaatste donaties:\n2 jan · eieren: 50M\n28 dec · Jan: 5M\n\n"
        "Bedankt voor het doneren!")
    assert uitkeringbericht([{"wie": "A", "bedrag": -5_000_000, "reden": "de bingo"},
                             {"wie": "B", "bedrag": -3_000_000, "reden": None}], 100_000_000) == (
        "💸 Door de winst van A van **5M** bij de bingo en B van **3M** is de clanpot nu **100M**.")


def opzet(rijen, test_mode=False):
    inst = {"clanpot_auto_vanaf": "2027-01-01T00:00:00+00:00"}
    verstuurd, verwijderd = [], []

    async def instelling(key):
        return inst.get(key)

    async def zet_instelling(key, waarde):
        inst[key] = waarde

    async def te_melden(_):
        return [r for r in rijen if not r.get("gemeld")]

    async def laatste():
        return [r for r in reversed(rijen) if r["soort"] == "donatie"][:5]

    async def stand():
        return 100_000_000

    async def meld(ids, _):
        for r in rijen:
            r["gemeld"] = r.get("gemeld") or r["id"] in ids

    async def werk_bij(id_, _):
        await meld([id_], None)

    async def stuur(_, tekst, instellingen):
        verstuurd.append(tekst)
        return SimpleNamespace(id=len(verstuurd))

    async def fetch_message(id_):
        async def delete():
            verwijderd.append(id_)
        return SimpleNamespace(delete=delete)

    async def kanaal(_):
        return SimpleNamespace(fetch_message=fetch_message)

    repo = SimpleNamespace(instelling=instelling, zet_instelling=zet_instelling, clanpot_te_melden=te_melden,
                           clanpot_laatste_donaties=laatste, clanpot_stand=stand, meld_clanpot_donaties=meld,
                           werk_clanpot_bij=werk_bij)
    cog = Clanpot.__new__(Clanpot)
    cog.bot = SimpleNamespace(repo=repo, stuur=stuur, _kanaal=kanaal)
    cog._meld_slot = asyncio.Lock()
    instellingen = SimpleNamespace(test_mode=test_mode, kanalen={"clanpot": 1})
    return cog, instellingen, inst, verstuurd, verwijderd


def rij(id_, soort="donatie", wie="Jan", bedrag=1_000_000):
    return {"id": id_, "soort": soort, "wie": wie, "bedrag": bedrag, "reden": None,
            "created_at": "2027-01-02T13:00:00+00:00"}


def test_elke_donatie_vervangt_het_vorige_bericht_en_uitkering_staat_apart():
    rijen = [rij("a")]
    cog, instellingen, inst, verstuurd, verwijderd = opzet(rijen)
    asyncio.run(cog._meld(instellingen, NU))
    rijen.append(rij("b", wie="Piet"))
    asyncio.run(cog._meld(instellingen, NU))
    asyncio.run(cog._meld(instellingen, NU))  # niets nieuws: niets doen
    assert len(verstuurd) == 2 and verwijderd == [1] and "Piet: 1M" in verstuurd[1] and "Jan: 1M" in verstuurd[1]
    rijen.append(rij("c", "uitkering", bedrag=-2_000_000))
    asyncio.run(cog._meld(instellingen, NU))
    assert verstuurd[2].startswith("💸") and verwijderd == [1] and inst[DONATIEBERICHT] == {"bericht": "2"}


def test_in_testmodus_niets():
    cog, instellingen, _, verstuurd, _ = opzet([rij("a")], test_mode=True)
    asyncio.run(cog._meld(instellingen, NU))
    assert verstuurd == []
