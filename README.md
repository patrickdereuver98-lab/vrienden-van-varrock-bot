# Vrienden van Varrock Discord-bot

Alles-in-één clanbot voor de OSRS-clan **Vrienden van Varrock**: ledenkoppeling via Wise Old Man,
tijd-gebaseerde ranks, 99/max-felicitaties (Gemini), BOTW/SOTW-events met Discord-agenda,
een welkomstbericht per DM en een leaderboard. Met een beveiligd **beheerdashboard** (Streamlit)
voor events, teksten, functies, logboek en winnaars. Supabase is de enige bron van waarheid.

```
 Discord  ⇄  bot (src/)  ⇄  Supabase  ⇄  dashboard (dashboard/)  ⇄  beheerder (browser, met login)
```
Bot en dashboard praten alleen via de database: het dashboard schrijft events, instellingen en
teksten weg, de bot leest die bij elke actie opnieuw en kondigt nieuwe events binnen een minuut aan.

## Snel starten
```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env   # vul de waarden in
python -m pytest tests/ -q
python -m src.bot.main
```

Dashboard lokaal: `streamlit run dashboard/app.py`. Online zetten (Railway of VPS): zie [`DEPLOY.md`](DEPLOY.md).

### Discord-bot instellen
- Developer Portal → Bot: token in `DISCORD_TOKEN`. Zet **Server Members Intent** aan (nodig voor
  het welkomstbericht).
- Uitnodigen met scopes `bot` + `applications.commands` en rechten: Send Messages, Embed Links,
  Manage Roles, Manage Events, Read Message History.
- Zet de rol van de bot **boven** alle rank-rollen, anders kan hij ze niet toekennen.
- Na de start in Discord: `/config kanaal` voor gz, events, ranks, welkom, bot_logs en test; `/config rol` per rank
  (of via het dashboard).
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
Leden: `/koppel`, `/ontkoppel`, `/mijnrank`, `/event lijst`, `/event stand`, `/leaderboard`, `/regels`,
`/status`, `/help`.
Staff: `/sync`, `/rankcheck`, `/koppel_lid`, `/zet_joindatum`, `/zet_rank`, `/event nieuw`,
`/event annuleer`, `/welkom_test`, `/testmodus`, `/config …`.

## Dashboard
Pagina's: **Overzicht** (kerncijfers, recente en komende rank-ups, meldingen, syncs), **Events**
(plannen en annuleren), **Winnaars** (hall of fame en geschiedenis), **Teksten** (welkom, regels,
felicitaties, rank-up), **Instellingen** (functies aan/uit, testmodus, kanalen, tijden, rank-ladder)
en **Logboek**.

Beveiliging: inloggen via Supabase Auth, alleen voor adressen in `DASHBOARD_ADMIN_EMAILS`; na vijf
mislukte pogingen is inloggen vijf minuten geblokkeerd. De service-role key blijft op de server.

## Ontwikkelen
Zie [`AGENTS.md`](AGENTS.md) voor architectuur, conventies en de hardnekkige lessen.
