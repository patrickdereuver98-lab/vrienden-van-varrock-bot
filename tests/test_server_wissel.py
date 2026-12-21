"""Actieve Discord-server: keuze uit het dashboard wint van DISCORD_GUILD_ID, wisselen ververst commands en lijsten."""

from types import SimpleNamespace

from src.bot.vvv_bot import VvvBot
from src.services.instellingen import uit_rijen


def test_instelling_actieve_server_wordt_gelezen():
    assert uit_rijen({"actieve_server": "1074589106308399184"}).actieve_server == 1074589106308399184
    assert uit_rijen({}).actieve_server is None


class NepBot:
    """Alleen wat guild_id/guild/wissel_server gebruiken."""

    guild_id = VvvBot.guild_id
    guild = VvvBot.guild
    wissel_server = VvvBot.wissel_server

    def __init__(self, env_id):
        self.config = SimpleNamespace(discord_guild_id=env_id)
        self.actieve_server = None
        self.guilds = [SimpleNamespace(id=1, name="Test"), SimpleNamespace(id=2, name="VvV")]
        self.syncs = 0
        self.lijsten = 0
        self.logs: list[str] = []
        bot = self

        class Polls:
            async def ververs_serverlijsten(self):
                bot.lijsten += 1

        self._polls = Polls()

        async def log(bericht, *_a, **_k):
            self.logs.append(bericht)

        self.repo = SimpleNamespace(log=log)

    def get_guild(self, gid):
        return next((g for g in self.guilds if g.id == gid), None)

    def get_cog(self, naam):
        return self._polls if naam == "Polls" else None

    async def sync_commands(self):
        self.syncs += 1
        return 0


def test_keuze_uit_dashboard_wint_van_omgeving():
    bot = NepBot(env_id=1)
    assert bot.guild().name == "Test"
    bot.actieve_server = 2
    assert bot.guild().name == "VvV"


async def test_wisselen_ververst_commands_en_lijsten_een_keer():
    bot = NepBot(env_id=1)
    assert await bot.wissel_server(2) is True
    assert bot.guild().name == "VvV"
    assert (bot.syncs, bot.lijsten) == (1, 1)
    assert bot.logs == ["🔀 Bot werkt nu in VvV (was Test)"]
    assert await bot.wissel_server(2) is False  # zelfde keuze: niets opnieuw doen
    assert bot.syncs == 1


async def test_onbekende_server_geeft_geen_guild():
    bot = NepBot(env_id=1)
    await bot.wissel_server(99)
    assert bot.guild() is None
