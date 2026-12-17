# Deployen: bot 24/7 op Railway, dashboard op Vercel

```
 Discord ⇄ bot (Railway, 24/7) ⇄ Supabase ⇄ dashboard (Vercel) ⇄ jij (browser, met inlog)
```
De bot en het dashboard praten alleen via Supabase-project `hwlissgwxvwqnfkadqqy`.

## 1. Eenmalig voorbereiden

**Discord Developer Portal → je app → Bot**
- Zet **Server Members Intent** aan (nodig voor het welkomstbericht) en **Message Content Intent**
  (nodig voor prefix-commando's zoals `!status`). Zonder deze twee weigert Discord de verbinding.
- De bot heeft in de server het recht **Bijnaam wijzigen** nodig om zijn bijnaam aan te passen.
- Kopieer het bottoken (`DISCORD_TOKEN`).

**Supabase → project `hwlissgwxvwqnfkadqqy`**
- Project Settings → API: noteer de Project URL, de `anon`/publishable key en de `service_role` key.
- Authentication → Sign In / Providers → Email: laat **Allow new users to sign up** aan (nodig voor
  Discord-login) en zet **Confirm email** aan. Een los Supabase-account geeft geen toegang: het
  dashboard laat alleen goedgekeurde accounts en adressen op de toegangslijst binnen.
- Authentication → URL Configuration: *Site URL* = het Vercel-adres; voeg bij *Redirect URLs*
  `https://<vercel-adres>/auth/callback` toe.

**Inloggen met Discord (optioneel, aanbevolen)**
- Discord Developer Portal → je app → **OAuth2** → *Redirects*: voeg
  `https://hwlissgwxvwqnfkadqqy.supabase.co/auth/v1/callback` toe. Kopieer de *Client ID* en
  *Client Secret* (Reset Secret).
- Supabase → Authentication → Sign In / Providers → **Discord**: aanzetten, Client ID en Secret plakken.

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
   | `DASHBOARD_ADMIN_EMAILS` | e-mailadressen die altijd admin zijn (komma-gescheiden) |

4. *Deploy*.

**Accounts.** Wie in het dashboard wil, logt in met Discord of maakt op `/aanmelden` een account met
gebruikersnaam en wachtwoord. Die aanvraag verschijnt bij **Gebruikers**, waar een admin hem goedkeurt
of weigert. Adressen in `DASHBOARD_ADMIN_EMAILS` zijn altijd admin (handig voor de eerste admin: is je
Discord-mailadres dat adres, dan kom je direct binnen). Rollen: *beheerder* mag alles behalve accounts
beheren, *admin* ook dat. Intrekken werkt direct, ook voor wie al is ingelogd.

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
