# Deployen: bot en dashboard 24/7 online

Bot en dashboard draaien als twee aparte containers uit deze repo. Ze delen alleen de
Supabase-database. **Aanbevolen: Railway** (deployt vanzelf bij elke push, geen server-onderhoud).
Een eigen VPS met Docker kan ook, zie onderaan.

## 1. Eenmalig voorbereiden

**Discord Developer Portal → je app → Bot**
- Zet **Server Members Intent** aan. Zonder deze intent werkt het welkomstbericht niet en
  weigert Discord de verbinding.
- Kopieer het bottoken (dat wordt `DISCORD_TOKEN`).

**Supabase (project `hwlissgwxvwqnfkadqqy`)**
- Project Settings → API: noteer de Project URL, de `anon`/publishable key en de `service_role` key.
- Authentication → Users → *Add user*: maak een account met jouw e-mailadres en een sterk wachtwoord.
  Dat adres zet je straks in `DASHBOARD_ADMIN_EMAILS`.
- Authentication → Sign In / Providers: zet **Allow new users to sign up** uit. Het dashboard
  laat alleen adressen op de beheerderslijst binnen, maar zo kan niemand zelf een account maken.

## 2. Railway

1. Maak op [railway.com](https://railway.com) een project → *Deploy from GitHub repo* → kies deze repo.
   Dat wordt de **bot**-service (gebruikt de `Dockerfile` in de root).
2. Voeg in hetzelfde project een tweede service toe uit dezelfde repo: het **dashboard**.
   Zet bij die service de variabele `RAILWAY_DOCKERFILE_PATH=Dockerfile.dashboard`.
3. Variabelen (tab *Variables*), per service:

   | Variabele | Bot | Dashboard |
   |---|---|---|
   | `DISCORD_TOKEN` | ✅ | |
   | `DISCORD_GUILD_ID` | ✅ | |
   | `SUPABASE_URL` | ✅ | ✅ |
   | `SUPABASE_SERVICE_KEY` | ✅ | ✅ |
   | `SUPABASE_ANON_KEY` | | ✅ |
   | `DASHBOARD_ADMIN_EMAILS` | | ✅ |
   | `GEMINI_API_KEY` (optioneel) | ✅ | |
   | `WOM_API_KEY` (optioneel) | ✅ | |

   Tip: zet de gedeelde Supabase-waarden als *Shared Variables* op projectniveau.
4. Dashboard → *Settings → Networking → Generate Domain*. Dat is je beheerpagina (HTTPS).
   De bot heeft geen domein nodig.
5. Laat de bot-service op **1 replica** staan: twee bots tegelijk zouden dubbel posten.

Railway deployt opnieuw bij elke push naar de gekoppelde branch.

## 3. Alternatief: eigen VPS met Docker

```bash
git clone https://github.com/patrickdereuver98-lab/vrienden-van-varrock-bot.git
cd vrienden-van-varrock-bot
cp .env.example .env && nano .env      # vul de waarden in
docker compose up -d --build
docker compose logs -f bot
```

Het dashboard luistert dan alleen op `127.0.0.1:8501`. Zet er een reverse proxy met HTTPS voor,
bijvoorbeeld Caddy: `beheer.jouwdomein.nl { reverse_proxy 127.0.0.1:8501 }`.
Bijwerken: `git pull && docker compose up -d --build`.

## 4. Na de eerste start

1. In Discord: `/config kanaal` voor gz, events, ranks, welkom, bot_logs en test
   (of vul de kanaal-ID's in op de dashboardpagina *Instellingen*).
2. Laat de **testmodus** aan tot alles klopt. In testmodus gaat alles naar het testkanaal en krijgen
   nieuwe leden nog geen DM; je ziet dan een voorbeeld in het testkanaal.
3. Test het welkomstbericht met `/welkom_test` (komt in je eigen DM).
4. Alles goed? Zet de testmodus uit in het dashboard of met `/testmodus aan:False`.
