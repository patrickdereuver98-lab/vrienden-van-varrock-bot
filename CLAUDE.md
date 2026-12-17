# CLAUDE.md

Hoofdinstructie voor Claude Code in deze repo. De volledige architectuur, conventies en
**Hardnekkige lessen** staan in [`AGENTS.md`](AGENTS.md): lees die eerst en volg ze.

Kort:
- Alles in het Nederlands, ook commits.
- Cogs dun, engines puur (geen `discord`-imports) en getest, AI alleen voor tekst op basis van feiten.
- Na elke wijziging: `python -m py_compile $(git ls-files '*.py')` en `python -m pytest tests/ -q`.
- Schrijf je teksten of prompts, gebruik dan `.agents/skills/humanizer/SKILL.md` en `.agents/skills/vvv-osrs-copy/SKILL.md`.
- Schemawijzigingen: pas `db/schema.sql` aan (idempotent houden) en rol uit als Supabase-migratie.
- Commit nooit `.env`, `*.xlsx` of andere persoonsgegevens.
