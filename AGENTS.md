# AGENTS.md — Vrienden van Varrock Discord-bot

Instructies voor elke AI-assistent (Claude Code, Codex, Gemini, Copilot) die in deze repo werkt.
`CLAUDE.md` verwijst hiernaar; houd beide in lijn.

## Wat is dit
Python-bot (discord.py) voor de OSRS-clan **Vrienden van Varrock** (Wise Old Man-groep `24359`).
Supabase (PostgreSQL) is de enige bron van waarheid. Zie `README.md` voor installatie.

## Taal
Alles in het Nederlands: Discord-teksten, slash-command-beschrijvingen, commentaar, docstrings,
foutmeldingen, testnamen én git-commits. OSRS-termen (99, max, KC, XP, boss) blijven zoals ze zijn.

## Architectuur: "cogs dun, engines puur & getest, AI gecontroleerd"
| Laag | Map | Regels |
|---|---|---|
| Discord-UI | `src/cogs/*.py` | Alleen invoer verzamelen, services aanroepen, embeds sturen. Geen reken- of ranklogica. |
| Domeinlogica | `src/services/*_engine.py`, `excel_import.py`, `osrs.py` | **Geen** `discord`- of netwerk-imports. Getypeerde invoer (dataclasses), gestructureerde uitvoer. 100% getest. |
| Orkestratie | `src/services/sync_service.py`, `koppel_service.py` | Combineert repo + clients + engines, zonder Discord-code. |
| API-clients | `src/services/wom_client.py`, `gemini_writer.py` | Timeouts, retries, rate-limits, samengevatte logging. |
| Database | `src/db/repository.py`, `db/schema.sql` | Enige plek waar de bot Supabase aanspreekt. |
| Dashboard | `dashboard/` (Next.js op Vercel) | `src/lib/data.ts` (lezen) en `src/lib/acties.ts` (server actions) zijn de enige databaselaag; pure logica in `src/lib/domein/` met vitest-tests; pagina's alleen UI. Lees `dashboard/AGENTS.md`: Next.js 16 wijkt af van wat je kent. |
| Gedeeld | `src/gedeeld/*.json` | Teksten, skills/bosses, functies en kanalen voor bot én dashboard. Kopie in `dashboard/src/lib/gedeeld/` moet gelijk blijven (test). |

## AI-regels
- Model `gemini-2.5-flash` via `GeminiWriter`; altijd een verzorgde fallback-tekst als Gemini faalt of geen key heeft.
- **Deterministisch eerst:** ranks, scores, winnaars, tijden en deduplicatie berekent Python/SQL. Gemini krijgt alleen de feiten en schrijft tekst.
- **Budget:** elke Gemini-aanroep gaat langs `AiBudget` (`services/ai_budget.py`): grens per dag (Pacific-dag, zoals Google telt) en per minuut, instelbaar als `ai_max_per_dag`/`ai_max_per_minuut` (0 = geen grens). Op = terugval, net als bij een fout. De teller staat in `bot_settings.ai_gebruik` (taken-ronde slaat hem op). Bingo heeft daarnaast `bingo_max_per_dag` per lid (Nederlandse dag), gecheckt vóór opslaan en vóór Gemini.
- Log AI-aanroepen samengevat (functie, model, status, lengte). Nooit keys, prompts of ruwe data loggen.
- Teksten volgen `.agents/skills/humanizer` en `.agents/skills/vvv-osrs-copy`.

## Verificatie (verplicht na elke wijziging)
```bash
ruff check .
python -m pytest tests/ -q
cd dashboard && npm run lint && npm run typecheck && npm test   # bij wijzigingen in dashboard/
```

## Hardnekkige lessen
1. **Nooit spammen bij de start.** Bestaande 99's/max worden bij de eerste sync als baseline vastgelegd (`announcements_log.posted = false`). Een account zonder vorige snapshot geeft nooit een melding.
2. **Elke melding is idempotent:** eerst `claim_melding` (unieke `dedupe_key`), dan posten, dan `bevestig_melding`. Mislukt de post, dan `geef_claim_vrij` zodat een volgende ronde het opnieuw probeert.
3. **Nooit automatisch downgraden** en nooit eind-/speciale ranks (`is_endpoint`) aanpassen. "Te hoge rank" = `skip_auto_rank_until_eligible`: wachten tot de diensttijd het inhaalt.
4. **"Rank me up!"-hangers:** de oude bot wachtte op WOM-ranks. De nieuwe bot rekent op `joined_clan_at` in Supabase en meldt in `#ranks`; staff kent in-game toe.
5. **Testmodus is standaard aan.** In testmodus: alles naar het testkanaal, geen rolwijzigingen, geen mentions, rank-ups met `test:`-prefix zodat de echte melding later alsnog komt.
6. **RSN's** altijd vergelijken via `normaliseer_rsn` (lowercase, trim, spatie = underscore = koppelteken); de weergavenaam apart bewaren.
7. **Join-datums** uit de oude sheet zijn rommelig (`24-11-16`, `2026-3-12`, `Onbekend`). Onbekend = `NULL`, nooit crashen.
8. **Tijden** intern in UTC; invoer en weergave in `Europe/Amsterdam` (let op zomertijd).
9. **Geen secrets of persoonsgegevens committen**: `.env`, `*.xlsx` en `data/` staan in `.gitignore`.
10. Supabase-tabellen hebben RLS aan zonder policies: alleen de service-role key heeft toegang. Het dashboard gebruikt die key alleen server-side (`server-only`, geen `NEXT_PUBLIC_`-variabelen). Toegang = Supabase Auth-login **én** (goedgekeurde rij in `dashboard_gebruikers` of adres in `DASHBOARD_ADMIN_EMAILS`); de database bevat ook accounts van een oude app. `vereisBeheerder()` bovenaan elke pagina en server action, `vereisAdmin()` voor accountbeheer.
11. **Bot ⇄ dashboard alleen via de database.** Nieuwe events (ook uit `/event nieuw`) worden aangekondigd door de trigger `aankondiging` in de event-ronde; annuleren uit het dashboard = status `annuleren`, de bot maakt er `geannuleerd` van en ruimt Discord op. Instellingen en teksten leest de bot bij elke actie opnieuw. Taken: dashboard schrijft `bot_opdrachten`, cog `taken` claimt atomisch (`wachtend` → `bezig`) en schrijft het resultaat terug; hartslag in `bot_status` elke 30 s.
14. **Vertrokken leden:** wie niet meer in de WOM-groep zit, wordt `verlaten` (geen rank-ups meer); komt iemand terug, dan weer actief. Verdwijnt meer dan 25% tegelijk, dan markeert de bot niemand (waarschijnlijk een WOM-probleem).
12. **Teksten** staan in `bot_texts` met een ingebouwde standaard in `services/teksten.py`. Placeholders als `{naam}`; onbekende blijven letterlijk staan, nooit crashen.
13. **Welkomstbericht:** in testmodus geen DM naar echte leden (voorbeeld in het testkanaal). DM dicht → welkomstkanaal. Eén welkom per lid per dag (`welkom:<id>:<datum>`).
15. **Commando's zijn hybride** (`commands.hybrid_command`/`hybrid_group`): één functie voor `/naam` én `<prefix>naam`. Staff-commando's krijgen `@staff` (uit `src/bot/commando.py`) onder de decorator. Keuzes als `str` met `@app_commands.choices` + `keuze_waarde()` (prefix-invoer). Prefix staat in-memory (`bot.prefix`) omdat `get_prefix` voor elk bericht draait; `taken` ververst prefix en bijnaam elke 30 s. Vereist de Message Content Intent.
16. **AI-berichtjes:** elke prompt is een bewerkbare tekst `ai_<soort>` (groep `ai` in `teksten.json`), `ai_stijl` is de systeeminstructie. `GeminiWriter.schrijf()` valt altijd terug op een vaste tekst (geen key, fout, timeout, of uitvoer die een mention/commando mist of nog `{placeholders}` bevat). Extraatjes (zoals de aankondigings-intro) hebben als terugval een lege tekst.
17. **PvM-bingo:** Gemini is alleen de ogen. `GeminiWriter.lees_afbeelding` geeft JSON terug; `bingo_engine.beslis` vinkt pas automatisch af als het gekozen vakje, de zelf nagerekende itemnaam (`zoek_vakje`), de zekerheidsdrempel en "nog niet af" allemaal kloppen. Anders `twijfel` (staff beoordeelt in het dashboard) of `afgekeurd`. Screenshots gaan naar de privé-bucket `bingo` (Discord-links verlopen), dubbele screenshots vallen af op sha256. Eén actieve bingo tegelijk (unieke index). Een tegel heeft een eis (`bingo_vakjes.eis`): aantal (3x), sets → onderdelen (`+`, allemaal nodig) → alternatieven (`/`, een van); bij meerdere sets (`;`) telt de set die het verst is. Elke goedgekeurde inzending is één item met een aantal; `tegel_stand` (Python) en `tegelStand` (TypeScript) rekenen hetzelfde uit en moeten gelijk blijven. Een inzending zonder item (oud of met de hand) maakt de hele tegel af. Een item dat de tegel niet verder helpt, wordt afgekeurd. Uitvinken zet inzendingen op `afgekeurd`, nooit verwijderen. Een geüpload kaartplaatje (`bingos.achtergrond`) wordt een raster van grootte × grootte (plus kopregel); Gemini kan er een tegelvoorstel uit lezen (`bingo_lezen` → `bingos.voorstel`), maar dat is alleen een voorstel dat staff nakijkt.
18. **Live top 10 en voorstellen:** per lopend event haalt de bot elk `stand_interval_minuten` (standaard 60, min. 15) één pagina gains op (`groep_gains(..., max_aantal=50)`, alleen die metric), bewaart de top in `events.live_stand` en werkt één vastgepind Discord-bericht bij (`stand_bericht_id`). Alleen leden met gain > 0 tellen; de kop groeit mee ("Live top 2" … max 10). SOTW = XP, BOTW = kc. Tussenstanden binnen 5 minuten hergebruiken die stand. Voorstellen (`event_concepten`, één open per soort) maakt `event_concepten.stel_voor` zonder WOM-calls; staff keurt ze goed in het dashboard, dan worden ze een gewoon event. Prijzen staan per plek in `events.prijzen`; een gedeelde plek krijgt allebei die prijs. Prijswinnaars buiten de top 3 staan ook in `event_winners`, maar tellen niet mee in de hall of fame.
19. **Zo min mogelijk Discord-berichten (wens van Patrick).** Per event alleen: aankondiging, herinnering voor de start, één live stand die wordt bewerkt, herinnering voor het einde en de uitslag met prijzen (`TriggerSoort` heeft niets anders). Een late aankondiging vervangt een herinnering waarvan het moment al is aangebroken (`Trigger.dekt`). Annuleren bewerkt de aankondiging. Rank-ups staan per dag in één bericht in `#ranks` (`rankup_dagbericht` in `bot_settings`, wordt aangevuld); ✅ eronder vinkt ze allemaal af. Routinestatus (sync-samenvatting, nieuwe voorstellen, welkom verstuurd, event aangekondigd/geannuleerd) gaat alleen naar het dashboard-logboek (`repo.log`); `log_staff` (ook `#bot-logs`) alleen voor fouten, waarschuwingen en staffacties. Voeg geen nieuwe losse berichten toe zonder dat te overleggen.
20. **Stemevents:** het stembericht wordt opgebouwd uit de opties die staff kiest (`stem_opties`: groep, naam, emoji, optioneel WOM-metric), nooit uit een vast template. `bouwStemBericht` (`dashboard/src/lib/domein/stemevent.ts`) laat lege velden weg; de server action bouwt het bericht zelf opnieuw op (de voorvertoning is alleen weergave). Max. 1800 tekens zodat de uitslag er later onder past. De uitslag (`stem_uitslag`) bewerkt het eigen stembericht, er komt geen nieuw bericht. De bot bewaart elke 6 uur zijn eigen server-emoji in `bot_settings.server_emojis`, zodat het dashboard `:naam:` kan omzetten.
21. **Itemzoeker (OSRS Wiki):** de bingo-editor zoekt items in `osrs_items` (cache van `prices.runescape.wiki/api/v1/osrs/mapping`, ververst als hij ouder is dan 14 dagen) en laadt droptabellen uit de wikitext (`{{DropsLine}}`, cache `osrs_droptabellen`, 7 dagen). Uniques = 1/100 of zeldzamer, plus pets. Drops die niet verhandelbaar zijn, komen met `bron = 'drop'` in de itemlijst. Altijd een herkenbare User-Agent (`WIKI_USER_AGENT`). Itemnamen met `+ / ; | # :` vallen af omdat ze de tegel-schrijfwijze breken. Iconen: bestandsnaam uit `osrs_items`, anders de wiki-conventie (`wiki_bestandsnaam`/`bestandVoor`).
22. **Teamindeling bingo:** het dashboard deelt leden in via de view `lid_stats` (security_invoker, actieve leden met skills en `wom_player_id`) en `wom_hiscores` (actuele ehb, ehp en KC per boss; het dashboard haalt per metric één WOM-groepsranglijst op, 6 uur geldig, max. 12 bosses). Speelsterkte 0–100: kaart-KC 30% (per boss t.o.v. het 90e percentiel), EHB 25%, combat, totaal en EHP elk 15%; ontbrekende onderdelen tellen naar verhouding niet mee. Niveau volgt vaste grenzen (`GRENZEN`, `niveauVolgensRegels`): endgame = combat 120+ én 50+ raids-KC of 250+ EHB, of 500+ EHB; midgame = combat 100+, of 90+ met 50+ EHB; de rest beginner. Staff kan per lid een eigen niveau zetten (`members.niveau_override`), dat wint. De speelsterkte verdeelt alleen binnen een niveau. `verdeel()` geeft elk team evenveel per niveau (±1) en ongeveer dezelfde sterkte. Bosses van de kaart komen uit de tegels en opgehaalde droptabellen (`bossesOpKaart`). Alleen leden met Discord-koppeling kunnen in een team.
23. **Ledenpopup:** op Leden en het tabblad Niveaus opent een naam een popup met live stats van Wise Old Man (`/players/:rsn`, één verzoek: skills, EHP/EHB, top 5 bosses) en de keuze voor een eigen niveau (`zetNiveau`).
