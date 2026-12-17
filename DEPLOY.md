# Deployen: bot 24/7 op Railway, dashboard op Vercel

```
 Discord ⇄ bot (Railway, 24/7) ⇄ Supabase ⇄ dashboard (Vercel) ⇄ jij (browser, met inlog)
```
De bot en het dashboard praten alleen via Supabase-project `hwlissgwxvwqnfkadqqy`.

## 1. Eenmalig voorbereiden

**Discord Developer Portal → je app → Bot**
- Zet **Server Members Intent** aan (nodig voor het welkomstbericht; zonder weigert Discord de verbinding).
- Kopieer het bottoken (`DISCORD_TOKEN`).

**Supabase → project `hwlissgwxvwqnfkadqqy`**
- Project Settings → API: noteer de Project URL, de `anon`/publishable key en de `service_role` key.
- Authentication → Users → *Add user → Create new user*: jouw e-mailadres met een sterk wachtwoord
  (vink *Auto Confirm User* aan).
- Authentication → Sign In / Providers → Email: zet **Allow new users to sign up** uit.
  (De database bevat nog accounts van een oude app; het dashboard laat sowieso alleen adressen op
  de toegangslijst binnen.)
- Authentication → URL Configuration: zet de *Site URL* op het Vercel-adres zodra je dat hebt.

## 2. Bot op Railway

1. [railway.com](https://railway.com) → *New Project → Deploy from GitHub repo* → kies deze repo.
   Railway gebruikt de `Dockerfile` in de root.
2. *Variables*: `DISCORD_TOKEN`, `DISCORD_GUILD_ID`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`
   (de service_role key) en optioneel `GEMINI_API_KEY` en `WOM_API_KEY`.
3. Laat het op **1 replica** staan: twee bots tegelijk zouden dubbel posten. Een domein is niet nodig.

Railway deployt opnieuw bij elke push naar de gekoppelde branch.

**Alternatief: eigen VPS met Docker**
```bash
git clone https://github.com/patrickdereuver98-lab/vrienden-van-varrock-bot.git && cd vrienden-van-varrock-bot
cp .env.example .env && nano .env
docker compose up -d --build && docker compose logs -f bot
```

## 3. Dashboard op Vercel

1. Ga naar [vercel.com/new](https://vercel.com/new) en importeer deze GitHub-repo als **nieuw project**
   (bijvoorbeeld `vvv-dashboard`; gebruik niet het project van een andere site).
2. **Root Directory: `dashboard`**. Framework: Next.js (wordt vanzelf herkend).
3. *Environment Variables* (zie `dashboard/.env.example`):

   | Variabele | Waarde |
   |---|---|
   | `SUPABASE_URL` | Project URL |
   | `SUPABASE_ANON_KEY` | anon/publishable key |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role key (geheim) |
   | `DASHBOARD_ADMIN_EMAILS` | jouw e-mailadres (meerdere: komma-gescheiden) |

4. *Deploy*. Daarna log je in op het `.vercel.app`-adres met het account uit stap 1.

Vercel deployt opnieuw bij elke push. Voeg je later staf toe: maak een account in Supabase en zet
het adres erbij in `DASHBOARD_ADMIN_EMAILS` (daarna *Redeploy*).

## 4. Na de eerste start

1. Dashboard → **Bot-instellingen**: vul de kanaal-ID's in (gz, events, ranks, welkom, bot-logs, test)
   en de Discord-rol-ID's bij de rank-ladder. Of in Discord met `/config kanaal` en `/config rol`.
2. Dashboard → **Verbindingen & taken**: de bot moet op *online* staan. Start een *Testbericht*.
3. Laat de **testmodus** aan tot alles klopt (alles gaat naar het testkanaal, nieuwe leden krijgen nog
   geen DM). Test het welkomstbericht met `/welkom_test`.
4. Kijk na de eerste WOM-sync in het **Logboek** welke leden "niet meer in de WOM-groep" staan. Dat zijn
   vaak naamverschillen met de oude sheet; zulke leden krijgen geen automatische rank-ups meer. Zijn
   het er meer dan een kwart, dan markeert de bot niemand en meldt hij dat (dan klopt er iets niet met WOM).
5. Alles goed? Zet de testmodus uit bij Bot-instellingen.
