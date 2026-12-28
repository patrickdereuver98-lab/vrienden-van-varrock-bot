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

## 3. Back-up van de database

Supabase maakt op het gratis pakket zelf geen back-ups. De bot zet daarom elke nacht om 04:00 een kopie van alle
tabellen in een bucket bij Railway en bewaart die 30 dagen. Screenshots en inlogsessies zitten er niet in. Is een
belangrijke tabel ineens meer dan de helft kleiner, dan blijven de oude back-ups staan en krijg je een melding.

**Instellen (eenmalig)**
1. Railway → het project → *Create → Bucket*, regio Amsterdam.
2. Bij de bot-service → *Variables*, met de naam van je bucket in plaats van `Bucket`:

   | Variabele | Waarde |
   |---|---|
   | `BACKUP_ENDPOINT` | `${{Bucket.ENDPOINT}}` |
   | `BACKUP_BUCKET` | `${{Bucket.BUCKET}}` |
   | `BACKUP_REGION` | `${{Bucket.REGION}}` |
   | `BACKUP_KEY_ID` | `${{Bucket.ACCESS_KEY_ID}}` |
   | `BACKUP_SECRET` | `${{Bucket.SECRET_ACCESS_KEY}}` |

3. Na de herstart maakt de bot meteen de eerste. Bot > Status in het dashboard laat zien wanneer de laatste is
   gemaakt; is die ouder dan anderhalve dag, dan komt er een storingsmelding.

**Terugzetten**
1. Zet de bot stil (Railway → service → *Remove deployment*), anders schrijft hij er tussendoor.
2. Zet de `BACKUP_…`-waarden in je lokale `.env` en maak het SQL-bestand:
   `python -m scripts.herstel_backup laatste herstel.sql` (`--lijst` toont welke er zijn).
3. Draai op de database eerst `db/schema.sql` en dan het herstel, met de verbinding uit Supabase → *Connect*:
   `psql "<verbinding>" -v ON_ERROR_STOP=1 -c "set client_encoding = 'UTF8'" -f db/schema.sql -f herstel.sql`.
   **Dit maakt de tabellen eerst leeg.** Gaat er in `herstel.sql` iets mis, dan blijven je gegevens zoals ze waren.
4. De bot weet na het terugzetten niet meer wat hij sinds die back-up heeft geplaatst. Zet daarom de testmodus aan
   en laat oude opdrachten vervallen, zodat er niets dubbel in de clankanalen komt:
   `psql "<verbinding>" -c "insert into bot_settings (key, value) values ('test_mode', 'true') on conflict (key) do update set value = 'true'" -c "update bot_opdrachten set status = 'fout' where status in ('wachtend', 'bezig')"`.
5. Gooi `herstel.sql` weg (er staan persoonsgegevens in) en start de bot weer. Kijk een dag in het testkanaal en
   zet dan de testmodus uit.

Ga je naar een nieuw Supabase-project, draai dan in het oude `select cron.unschedule('bot-uitval');`. Anders meldt het
oude project dat de bot weg is.

Bij een nieuw Supabase-project vraagt iedereen behalve `DASHBOARD_ADMIN_EMAILS` opnieuw toegang tot het dashboard
aan: de inlogaccounts zelf horen bij Supabase Auth en zitten niet in de back-up.

## 4. Dashboard op Vercel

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

**Accounts.** Wie in het dashboard wil, logt in met Discord. Een nieuwe gebruiker komt als aanvraag
bij **Gebruikers**, waar een admin hem goedkeurt
of weigert. Adressen in `DASHBOARD_ADMIN_EMAILS` zijn altijd admin (handig voor de eerste admin: is je
Discord-mailadres dat adres, dan kom je direct binnen). Rollen: *beheerder* mag alles behalve accounts
beheren, *admin* ook dat. Intrekken werkt direct, ook voor wie al is ingelogd.

## 5. Na de eerste start

1. Dashboard → **Bot-instellingen**: vul de kanaal-ID's in (gz, events, ranks, welkom, bot-logs, test)
   en de Discord-rol-ID's bij de rank-ladder. Of in Discord met `/config kanaal` en `/config rol`.
2. Dashboard → **Verbindingen & taken**: de bot moet op *online* staan. Start een *Testbericht*.
3. Laat de **testmodus** aan tot alles klopt (alles gaat naar het testkanaal, nieuwe leden krijgen nog
   geen DM). Test het welkomstbericht met `/welkomtest`.
4. Kijk na de eerste WOM-sync in het **Logboek** welke leden "niet meer in de WOM-groep" staan. Dat zijn
   vaak naamverschillen met de oude sheet; zulke leden krijgen geen automatische rank-ups meer. Zijn
   het er meer dan een kwart, dan markeert de bot niemand en meldt hij dat (dan klopt er iets niet met WOM).
5. Alles goed? Zet de testmodus uit bij Bot-instellingen.

## 6. Drops via Dink (proef, per drop-event)

[Dink](https://github.com/pajlads/DinkPlugin) is een RuneLite-plugin die bij een drop zelf een screenshot plaatst.
Zet bij het drop-event **Drops via Dink aannemen** aan en maak in Discord een webhook op het inleverkanaal. Deelnemers
vullen dat adres in bij Dink, onder *Loot*, met screenshots aan. De bot pakt alleen items uit het event op en staff
keurt elke drop zelf goed. Wie het webhookadres kent, kan in dat kanaal berichten
plaatsen, wijzigen en wissen, ook onder een andere naam. Daarom keur je Dink-drops alleen in het dashboard goed, naar de
screenshot die de bot zelf bewaarde. Verwijder de webhook na het event.
