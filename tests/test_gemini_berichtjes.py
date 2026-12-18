"""AI-berichtjes: prompts uit de bewerkbare teksten, en altijd een veilige terugval."""

import asyncio
from types import SimpleNamespace

from src.services.gemini_writer import Feiten99, GeminiWriter, commandos_in
from src.services.teksten import DEFINITIES, PER_KEY


class NepGemini:
    """Doet alsof het Gemini is: onthoudt de opdracht en geeft een vast antwoord."""

    def __init__(self, antwoord: str):
        self.antwoord = antwoord
        self.opdrachten: list[tuple[str, str]] = []
        self.aio = SimpleNamespace(models=SimpleNamespace(generate_content=self._genereer))

    async def _genereer(self, model, contents, config):
        self.opdrachten.append((contents, config.system_instruction))
        return SimpleNamespace(text=self.antwoord)


def run(coro):
    return asyncio.run(coro)


def test_elke_ai_soort_heeft_een_prompt_en_stijl():
    ai = {d.key for d in DEFINITIES if d.groep == "ai"}
    assert {"ai_stijl", "ai_99", "ai_max", "ai_uitslag", "ai_aankondiging",
            "ai_herinnering_start", "ai_herinnering_einde", "ai_welkom"} <= ai
    # Vervallen berichten (losse start-melding, dagelijkse tussenstand, losse rank-ups) hebben geen prompt meer.
    assert not {"ai_start", "ai_tussenstand", "ai_rankup"} & ai


def test_prompt_en_stijl_komen_uit_de_teksten():
    nep = NepGemini("Gz <@1>, mooie cape!")
    w = GeminiWriter(api_key=None, client=nep)
    eigen = {"ai_99": "Kort: {wie} heeft 99 {skill}.", "ai_stijl": "Praat als een piraat."}
    tekst = run(w.schrijf_99(Feiten99("Jan", "<@1>", "woodcutting", 1), prompts=eigen))
    assert tekst == "Gz <@1>, mooie cape!"
    opdracht, stijl = nep.opdrachten[0]
    assert opdracht == "Kort: <@1> (Jan) heeft 99 Woodcutting." and stijl == "Praat als een piraat."


def test_standaardprompt_als_er_geen_eigen_is():
    nep = NepGemini("Top!")
    run(GeminiWriter(api_key=None, client=nep).schrijf("herinnering_start",
                                                    {"titel": "Zulrah-week", "doel": "Zulrah", "minuten": 60}, "x"))
    opdracht, stijl = nep.opdrachten[0]
    assert "Zulrah-week" in opdracht and stijl == PER_KEY["ai_stijl"].standaard


def test_ai_die_de_mention_vergeet_wordt_afgekeurd():
    w = GeminiWriter(api_key=None, client=NepGemini("Gz Jan!"))
    tekst = run(w.schrijf_99(Feiten99("Jan", "<@1>", "woodcutting", 1), sjabloon="vast {wie}"))
    assert tekst == "vast <@1> (Jan)"


def test_welkom_behoudt_commandos_anders_vaste_tekst():
    vast = "Welkom Piet! Koppel je naam met `/koppel <rsn>` en lees /regels."
    assert commandos_in(vast) == {"/koppel", "/regels"}
    goed = GeminiWriter(api_key=None, client=NepGemini("Hoi Piet! Doe even /koppel en check /regels."))
    assert run(goed.schrijf_welkom(vast, "Piet", "VvV")).startswith("Hoi Piet")
    slecht = GeminiWriter(api_key=None, client=NepGemini("Hoi Piet, welkom!"))
    assert run(slecht.schrijf_welkom(vast, "Piet", "VvV")) == vast


def test_overgebleven_placeholder_en_uitgezette_ai_geven_vaste_tekst():
    w = GeminiWriter(api_key=None, client=NepGemini("Gz {wie}!"))
    assert run(w.schrijf("99", {"skill": "Agility"}, "vast")) == "vast"
    nep = NepGemini("mooi")
    assert run(GeminiWriter(api_key=None, client=nep).schrijf("herinnering_start", {}, "vast", ai=False)) == "vast"
    assert nep.opdrachten == []


def test_zonder_key_lege_fallback_voor_extraatjes():
    assert run(GeminiWriter(api_key=None).schrijf("rankup", {"rsn": "Jan"}, "")) == ""


def test_nep_mentions_worden_naam():
    from src.services.gemini_writer import zonder_nep_mentions
    assert zonder_nep_mentions("Gz <@Freggle2525>, top!") == "Gz Freggle2525, top!"
    assert zonder_nep_mentions("Gz <@iron bendja>!") == "Gz iron bendja!"
    assert zonder_nep_mentions("Gz <@123456789>!") == "Gz <@123456789>!"
