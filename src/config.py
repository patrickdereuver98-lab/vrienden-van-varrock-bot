"""Leest configuratie uit de omgeving (.env). Secrets worden nooit gelogd."""

from __future__ import annotations

import os
from dataclasses import dataclass

from dotenv import load_dotenv


class ConfigFout(RuntimeError):
    pass


@dataclass(frozen=True)
class Config:
    discord_token: str
    discord_guild_id: int | None
    supabase_url: str
    supabase_service_key: str
    gemini_api_key: str | None
    gemini_model: str
    wom_api_key: str | None
    wom_user_agent: str
    log_level: str


def laad_config(vereist_discord: bool = True) -> Config:
    load_dotenv()
    ontbrekend = [k for k in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY") if not os.getenv(k)]
    if vereist_discord and not os.getenv("DISCORD_TOKEN"):
        ontbrekend.append("DISCORD_TOKEN")
    if ontbrekend:
        raise ConfigFout(f"Ontbrekende omgevingsvariabelen: {', '.join(ontbrekend)} (zie .env.example)")
    guild = os.getenv("DISCORD_GUILD_ID", "").strip()
    return Config(
        discord_token=os.getenv("DISCORD_TOKEN", ""),
        discord_guild_id=int(guild) if guild.isdigit() else None,
        supabase_url=os.environ["SUPABASE_URL"],
        supabase_service_key=os.environ["SUPABASE_SERVICE_KEY"],
        gemini_api_key=os.getenv("GEMINI_API_KEY") or None,
        gemini_model=os.getenv("GEMINI_MODEL") or "gemini-2.5-flash",
        wom_api_key=os.getenv("WOM_API_KEY") or None,
        wom_user_agent=os.getenv("WOM_USER_AGENT") or "vvv-discord-bot",
        log_level=os.getenv("LOG_LEVEL", "INFO"),
    )
