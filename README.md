# Vrienden van Varrock Discord-bot

Alles-in-één clanbot voor de OSRS-clan **Vrienden van Varrock**: ledenkoppeling via Wise Old Man,
tijd-gebaseerde ranks, 99/max-felicitaties (Gemini), BOTW/SOTW-events met Discord-agenda,
een welkomstbericht per DM en een leaderboard. Met een beveiligd **beheerdashboard** (Next.js op
Vercel) voor leden, events, teksten, instellingen, taken, logboek en winnaars. Supabase is de enige
bron van waarheid.

```
 Discord  ⇄  bot (src/)  ⇄  Supabase  ⇄  dashboard (dashboard/)  ⇄  beheerder (browser, met login)
```
Bot en dashboard praten alleen via de database: het dashboard schrijft events, instellingen,
teksten en taken weg; de bot leest die bij elke actie opnieuw, kondigt nieuwe events binnen een
minuut aan, voert taken binnen 30 seconden uit en meldt elke 30 seconden een hartslag.

## Snel starten
```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env   # vul de waarden in
python -m pytest tests/ -q
python -m src.bot.main
```

Dashboard lokaal: `cd dashboard && cp .env.example .env.local && npm install && npm run dev`.
Online zetten (bot op Railway, dashboard op Vercel): zie [`DEPLOY.md`](DEPLOY.md).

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
Leden: `/vvv` (snelmenu met knoppen), `/koppel`, `/ontkoppel`, `/mijnrank`, `/rankups`, `/event lijst`,
`/event stand`, `/bingo`, `/bingo stand`, `/bingo geschiedenis`, `/top`, `/regels`, `/status`, `/help`.
Staff (rol vanaf "staff vanaf rol" in het dashboard, standaard Captain): `/sync`, `/rankcheck`, `/koppellid`,
`/joindatum`, `/zetrank`, `/event nieuw`, `/event bericht`, `/event annuleer`, `/bingo team`, `/poll`, `/welkomtest`.
Beheer (Server beheren): `/testmodus`, `/config …`. De oude namen werken nog als prefix-alias.
RSN's en bingoteams vullen aan terwijl je typt. `/help` toont alleen wat jij mag gebruiken.

## Dashboard
Map `dashboard/` (Next.js, App Router). Zoeken door alles met Ctrl+K (of ⌘K), iets nieuws maken met "+ Nieuw" in het menu. Pagina's: **Overzicht** (kerncijfers, bot online/offline,
recente en komende rank-ups, meldingen, syncs), **Leden** (zoeken, join-datum en rank aanpassen),
**Events** (plannen en annuleren), **Winnaars** (hall of fame en geschiedenis), **Teksten** (welkom,
regels, felicitaties, rank-up), **Bot-instellingen** (functies aan/uit, testmodus, kanalen, tijden,
rank-ladder), **Verbindingen & taken** (status van Discord, Supabase, Wise Old Man en Gemini; WOM-sync,
rank-check, commands registreren en testbericht starten), **Logboek** en **Gebruikers** (alleen admins:
aanvragen goedkeuren, rollen, toegang intrekken).

Beveiliging: inloggen via Supabase Auth (Discord of gebruikersnaam/wachtwoord). Alleen goedgekeurde
accounts (`dashboard_gebruikers`) en adressen in `DASHBOARD_ADMIN_EMAILS` komen binnen. Elke pagina
en elke server action controleert dat opnieuw. De service-role key staat alleen op de server
(`server-only`), nooit in de browser.

## Ontwikkelen
- Bot: `ruff check . && python -m pytest tests/ -q`
- Dashboard: `cd dashboard && npm run lint && npm run typecheck && npm test && npm run build`
- Gedeelde definities (teksten, skills/bosses, functies, kanalen) staan in `src/gedeeld/*.json`.
  Wijzig ze daar en kopieer ze naar `dashboard/src/lib/gedeeld/`; een test bewaakt dat ze gelijk zijn.

Zie [`AGENTS.md`](AGENTS.md) voor architectuur, conventies en de hardnekkige lessen.
