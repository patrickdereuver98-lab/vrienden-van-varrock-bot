# Vrienden van Varrock Discord-bot

Alles-in-één clanbot voor de OSRS-clan **Vrienden van Varrock**: ledenkoppeling via Wise Old Man,
tijd-gebaseerde ranks, 99/max-felicitaties (Gemini) en BOTW/SOTW-events met Discord-agenda.
Supabase is de enige bron van waarheid.

## Snel starten
```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env   # vul de waarden in
python -m pytest tests/ -q
python -m src.bot.main
```

### Discord-bot instellen
- Developer Portal → Bot: token in `DISCORD_TOKEN`. Geen privileged intents nodig.
- Uitnodigen met scopes `bot` + `applications.commands` en rechten: Send Messages, Embed Links,
  Manage Roles, Manage Events, Read Message History.
- Zet de rol van de bot **boven** alle rank-rollen, anders kan hij ze niet toekennen.
- Na de start in Discord: `/config kanaal` voor gz, events, ranks, bot_logs en test; `/config rol` per rank.
  De testmodus staat standaard aan; zet hem uit met `/testmodus aan:False` als alles goed werkt.

## Database
- Schema: `db/schema.sql` (idempotent, RLS aan; alleen de service-role key heeft toegang).
- Eenmalige import van de oude sheet:
  ```bash
  python -m scripts.import_excel "vrienden vv.xlsx" --dry-run
  python -m scripts.import_excel "vrienden vv.xlsx"
  ```
  De eerste WOM-sync legt bestaande 99's als baseline vast, zonder berichten.

## Commands
Leden: `/koppel`, `/ontkoppel`, `/mijnrank`, `/event lijst`, `/event stand`, `/status`, `/help`.
Staff: `/sync`, `/rankcheck`, `/koppel_lid`, `/zet_joindatum`, `/zet_rank`, `/event nieuw`,
`/event annuleer`, `/testmodus`, `/config …`.

## Ontwikkelen
Zie [`AGENTS.md`](AGENTS.md) voor architectuur, conventies en de hardnekkige lessen.
