"""Startpunt: `python -m src.bot.main`."""

from __future__ import annotations

import asyncio
import logging

from src.bot.vvv_bot import VvvBot
from src.config import laad_config
from src.db.repository import Repository
from src.services.gemini_writer import GeminiWriter
from src.services.wom_client import WomClient


async def start() -> None:
    config = laad_config()
    logging.basicConfig(
        level=config.log_level,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    # Voorkom dat httpx volledige URL's (met mogelijke tokens) op INFO logt.
    logging.getLogger("httpx").setLevel(logging.WARNING)

    repo = await Repository.verbind(config.supabase_url, config.supabase_service_key)
    wom = WomClient(api_key=config.wom_api_key, user_agent=config.wom_user_agent)
    gemini = GeminiWriter(config.gemini_api_key, model=config.gemini_model)
    if not gemini.actief:
        logging.getLogger(__name__).warning("Geen GEMINI_API_KEY: de bot gebruikt standaardteksten")

    bot = VvvBot(config, repo, wom, gemini)
    async with bot:
        await bot.start(config.discord_token)


def main() -> None:
    asyncio.run(start())


if __name__ == "__main__":
    main()
