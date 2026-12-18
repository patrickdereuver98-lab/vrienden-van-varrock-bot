# Redesign-plan beheerdashboard

Laatste design-audit van het VvV-dashboard (18-12-2026) en het plan voor het redesign. Dit document
bouwt nog niets; het zegt wat we gaan veranderen, waarom, en in welke volgorde.

**Wat er bekeken is:** de code op `main` plus de open PR's die het dashboard raken: #18 (live top 10,
voorstellen, prijzenlijst), #17 (bingo-tegels en kaartplaatje) en #12 (rank-ups-pagina). Daarnaast de
screenshots en beoordelingen in de projectmap (`dashboard-redesign/`, `design-audit/`, `events-live/`,
`bingo/`). De app is niet live doorgeklikt: dat kan pas met de echte Supabase-sleutel. Punten die alleen
in de browser te checken zijn, staan als "nog te testen".

**Gebruikte methodes:** design-critique, accessibility-review (WCAG 2.1 AA), design-system-audit en
UX-copy-review.

---

## 1. Samenvatting

De eerste redesignronde heeft het fundament goed neergezet: één donker thema met tokens, lijn-iconen,
een "Nu nodig"-lijst bovenaan het overzicht, zichtbare focus en tabellen die op een telefoon stapelen.
Wat sindsdien is bijgekomen (bingo, live top 10, voorstellen, prijzenlijst, AI-limieten, rank-ups) is
steeds als extra kaart onderaan een bestaande pagina gezet. Daardoor zijn drie pagina's lange
scrollpagina's geworden zonder duidelijke volgorde: **Events**, **PvM-bingo (detail)** en
**Instellingen**. Het menu groeit naar 12 items in een indeling die niet meer klopt.

De drie grootste winsten (plus een warmer palet dat beter bij het schild past, zie hoofdstuk 6):

1. **Menu en indeling opnieuw ordenen** naar wat staff doet: clan bijhouden, activiteiten draaien,
   de bot instellen.
2. **De drie lange pagina's opknippen** in tabbladen met een vaste volgorde: eerst wat nu loopt en
   wat op jou wacht, dan plannen, dan instellen.
3. **"Nu nodig" uitbreiden tot de echte inbox**: bingo-twijfels, voorstellen om goed te keuren, prijzen
   om uit te keren en rank-ups om af te vinken horen daar ook, met een teller in het menu.

---

## 2. Design-critique

### Eerste indruk
Rustig en herkenbaar als "VvV". Het overzicht doet wat het moet: begroeting, status, wat er nodig is.
Op de nieuwere pagina's valt het oog eerst op formulieren (Nieuw event, Tegels opslaan) in plaats van
op wat er loopt of op jou wacht.

### Bruikbaarheid

| Bevinding | Ernst | Aanpak |
|---|---|---|
| Events: wat loopt (live top), wat te keuren is (voorstellen), wat nieuw moet (formulier) en de lijst staan als vier blokken onder elkaar. "Nieuw event" staat pas na ±1000 px. | 🔴 | Tabbladen *Lopend · Voorstellen · Planning*; "Nieuw event" als knop rechtsboven die een paneel opent. |
| Bingo-detail heeft negen kaarten op één pagina (beoordelen, kaart, stand, AI-voorstel, tegels, plaatje, teams, instellingen, inzendingen). Opzet en dagelijks gebruik lopen door elkaar. | 🔴 | Tabbladen *Beoordelen · Kaart en stand · Inzendingen · Opzet*. Een stappenbalk *Opzetten → Loopt → Afgelopen* bovenaan. |
| Instellingen heeft zes losse formulieren met elk een knop "Opslaan". Niet te zien wat wel en niet bewaard is. | 🔴 | Subnavigatie per onderwerp, één formulier per tab, knop met wat hij opslaat, en een "niet opgeslagen"-melding. |
| Verwijderen, annuleren en toegang intrekken gebeuren met één klik, zonder bevestiging of ongedaan maken. | 🔴 | Bevestigingsdialoog met gevolg en een knop die de actie noemt ("Bingo verwijderen"). |
| Bingo-twijfels, voorstellen en uit te keren prijzen verschijnen niet in "Nu nodig". Staff moet zelf langs drie pagina's. | 🟡 | Nieuwe aandachtspunten in `lib/domein/aandacht.ts` + tellers in het menu. |
| Teksten: 17 grote editors open onder elkaar (en het worden er meer), zonder zoeken of filter. | 🟡 | Zoekveld, filter "alleen aangepast", editor dichtgeklapt tot je erop klikt. |
| Prijzenlijst staat op Winnaars, maar het uitkeren hoort bij afgelopen events. | 🟡 | Tab "Uit te keren" op Winnaars bovenaan, plus aandachtspunt. |
| Datumvelden tonen het formaat van de browser (vaak `12/25/2026, 12:18 PM`). | 🟡 | Onder elk veld een NL-voorbeeld ("vr 25 dec, 12:18"), of een eigen datumkiezer met 24-uursklok. |
| "Verbindingen & taken" herhaalt de aandachtspunten van het overzicht. | 🟢 | Hernoemen naar *Status*: alleen verbindingen, taken en syncs. Aandachtspunten alleen op het overzicht. |
| Geen laad- of foutpagina's (`loading.tsx`, `error.tsx` ontbreken). Bij een trage database zie je niets. | 🟢 | Skeletons per pagina en één nette foutpagina met "Opnieuw proberen". |

### Visuele hiërarchie
- **Wat valt eerst op:** op Events de twee live-top-kaarten (goed), maar daarna het gouden
  "Goedkeuren en plannen" tweemaal plus "Event aanmaken" en "Schrijf en plaats": vier primaire
  knoppen in één scherm. Per scherm hoort één primaire actie.
- **Leesvolgorde:** de lange pagina's hebben geen ankers. Een tab of subnavigatie vervangt scrollen.
- **Witruimte:** het formulier "Nieuw event" staat in een smalle kolom van 20rem; knoppen als
  "Boss of the Week" breken over twee regels. In een paneel van 28 tot 32rem past alles op één regel.
- **Gelijke zwaarte:** "Bericht met AI" weegt even zwaar als "Nieuw event", terwijl het een extraatje
  is. Hoort als actie bij een lopend event ("Extra bericht met AI…").

### Wat goed werkt
- "Nu nodig" met een knop per punt is het sterkste deel van het dashboard. Daarop doorbouwen.
- Teksten zijn helder en Nederlands, met uitleg wat iets doet in Discord.
- Status staat altijd in tekst, niet alleen in kleur.
- Zoekbalk met filters (Leden, Events, Winnaars) is consistent en snel.
- De bingokaart met voortgang is duidelijk en ziet er in Discord hetzelfde uit als in het dashboard.

---

## 3. Informatiearchitectuur

### Huidig menu (na PR 12)
```
Clan:   Overzicht · Leden · Events · Winnaars · Berichten & polls · PvM-bingo · Rank-ups
Bot:    Teksten · Instellingen · Verbindingen & taken · Logboek
Beheer: Gebruikers
```
"Clan" is een mengsel van ledenbeheer en activiteiten; Rank-ups en Leden staan los van elkaar.

### Voorstel
```
Overzicht                      (inbox: alles wat op jou wacht)

Leden
  Leden                        (lijst, bewerken)
  Rank-ups            [3]      (af te vinken, komende)

Activiteiten
  Events              [2]      (lopend · voorstellen · planning)
  PvM-bingo           [5]      (beoordelen · kaart · inzendingen · opzet)
  Winnaars en prijzen [4]      (uit te keren · hall of fame · geschiedenis)
  Berichten en polls

Bot
  Instellingen                 (algemeen · kanalen · ranks · events · AI)
  Teksten
  Status                       (verbindingen · taken · syncs)
  Logboek

Beheer (alleen admin)
  Gebruikers          [1]
```
De tellers zijn dezelfde getallen als in "Nu nodig", zodat je vanuit elk scherm ziet waar werk ligt.
Op mobiel: een onderbalk met *Overzicht · Leden · Activiteiten · Meer* in plaats van alleen het
hamburgermenu, omdat staff het dashboard vooral op de telefoon gebruikt om snel iets goed te keuren.

---

## 4. Toegankelijkheid (WCAG 2.1 AA)

Eerdere axe-scan gaf 0 overtredingen. Deze review kijkt naar wat een automatische scan mist en naar de
nieuwe pagina's.

**Gevonden:** 10 · kritiek 1 · groot 5 · klein 4

| # | Bevinding | Criterium | Ernst | Aanpak |
|---|---|---|---|---|
| 1 | Destructieve acties zonder bevestiging of herstel (bingo, template, toegang, event) | 3.3.4 (geest), best practice | 🔴 | Bevestigingsdialoog (`<dialog>` met focus-trap, Esc sluit, focus terug op de knop) |
| 2 | Bij een fout in een formulier krijgt alleen de melding onderaan tekst; velden krijgen geen `aria-invalid` of `aria-describedby`, focus blijft op de knop | 3.3.1, 3.3.3 | 🟡 | Fouten per veld teruggeven uit de server action; focus naar het eerste foute veld |
| 3 | `Melding soort="waarschuwing"` heeft `role="alert"`, ook voor vaste tekst die bij het laden al staat. Schermlezers roepen dat elke keer om | 4.1.3 | 🟡 | `role="alert"` alleen voor nieuwe meldingen; vaste waarschuwingen zonder live-rol |
| 4 | Knoppen zijn ±36 px hoog, menuknop op mobiel ±36 px, checkboxes 16 px | 2.5.5 (AAA, maar gewenst op telefoon) | 🟡 | Op mobiel min. 44 px voor knoppen en schakelaars; checkbox als schakelaar met grotere klikzone |
| 5 | Tabellen op mobiel krijgen `display:block`; Safari/VoiceOver laat dan de tabelstructuur vallen | 1.3.1 | 🟡 | Expliciet `role="table"`, `role="row"`, `role="cell"` toevoegen in `Tabel`, of op mobiel een echte lijst renderen |
| 6 | Live top gebruikt medaille-emoji; ander uiterlijk per toestel en uitspraak verschilt | 1.1.1 | 🟢 | Positie als getal met een gekleurd rondje, en `sr-only` "1e plaats" |
| 7 | Veel hulptekst in 12 px (`text-xs`, 67 keer). Contrast is goed (6:1), maar klein om te lezen | 1.4.4 (leesbaarheid) | 🟢 | Hulptekst naar 13 px, `text-xs` alleen voor labels en badges |
| 8 | Schakelaars zijn checkboxes zonder `role="switch"`; de staat "aan/uit" wordt niet zo genoemd | 4.1.2 | 🟢 | Eigen `Schakelaar`-component met `role="switch"` en `aria-checked` |
| 9 | Bingokaart in het dashboard gebruikt het plaatje als CSS-achtergrond | 1.1.1 | 🟢 | Tegelnaam altijd als tekst in de cel (ook `sr-only` als het plaatje de naam al toont) |
| 10 | Rand van invoervelden (`#232c3b` op `#0b0e14`) haalt 1,4:1; een veld is zonder focus slecht te zien | 1.4.11 | 🟡 | Aparte token `rand-veld` met ≥ 3:1 (zie hoofdstuk 6) |

**Contrast:** alle teksttokens halen ≥ 4,5:1 op het paneel (gemeten in ronde 1). Nieuw te checken: de
gouden tekst op `bg-goud/10` in de voorstellen-kaart en `text-orange-300` op `bg-orange-400/[0.07]`.

**Nog te testen in de browser:** 200% zoom op Events en Bingo, toetsenbord door de tabbladen,
VoiceOver op iPhone (stond al open), en de nieuwe dialoog.

---

## 5. Design-system-audit

**Bekeken:** `ui.tsx` (PaginaKop, Kaart, KaartLink, Kerncijfer, Badge, Tabel, LegeStaat, Melding),
`ActieFormulier`/`Knop`, `Zoekbalk`, `Grafiek`, `globals.css`.
**Score:** 68/100. Goede basis, maar statuskleuren en kleine patronen leven nog per pagina.

### Tokens

| Categorie | Gedefinieerd | Hardcoded gevonden |
|---|---|---|
| Kleur | 11 tokens (goud, oppervlakken, tekst) | 52 Tailwind-kleuren voor status (`orange-300`, `rose-500`, `emerald-400`, `sky-400`…), verspreid over 14 bestanden |
| Typografie | alleen font-familie | grootte per pagina; geen schaal voor paginatitel, sectiekop, hulptekst |
| Ruimte | Tailwind-standaard | consequent genoeg (`gap-6`, `p-5 sm:p-6`) |
| Radius | — | `rounded-lg`/`rounded-xl` door elkaar voor hetzelfde soort vlak |

### Componenten

| Component | Staten | Varianten | Probleem |
|---|---|---|---|
| Knop | bezig, uit | primair, secundair, gevaar | Geen klein formaat en geen "ghost"; tabellen gebruiken volle knoppen. "Bezig…" vervangt het label, waardoor de knop verspringt |
| Badge | ✅ | 5 soorten | Overzicht heeft een eigen `Status`-pil; dubbel |
| Melding | — | info, waarschuwing | Geen "succes" en "fout"; `role` niet goed (zie toegankelijkheid, punt 3) |
| Schakelaar | — | — | Leeft alleen in `instellingen/page.tsx` |
| Tabbladen | — | — | Bestaat niet, nodig voor stap 6 tot 8 |
| Dialoog | — | — | Bestaat niet, nodig voor bevestigen en "Nieuw event" |
| Lege staat | ✅ | — | Standaardtekst "Nog niets om te tonen." zegt niet wat je kunt doen |

### Naamgeving

| Wat | Nu | Voorstel |
|---|---|---|
| Event-soort | `[BOTW] Zulrah` in tekst, soms als klein label | Overal een `Badge` "BOTW"/"SOTW" |
| Paginatitel vs menu | "Bot-instellingen" / "Instellingen" | Eén naam: "Instellingen" |
| Status van events | Loopt, Gepland, Afgelopen, Annuleren, Geannuleerd | "Annuleren" → "Wordt geannuleerd" |

---

## 6. Kleur, typografie en stijl

### Uitgangspunt: het schild
Het logo is een goudrand om een diep wijnrood-bruin schild met een gouden V. Het huidige dashboard
gebruikt alleen het goud; de vlakken zijn koel blauwgrijs (`#121722`), wat los staat van het logo en
meer op een standaard-adminpaneel lijkt. Voorstel: de neutrale kleuren een fractie **warmer** maken
(richting het bruin van het schild) en het **wijnrood** als tweede merkkleur gebruiken voor een paar
vlakken met karakter. Het blijft een rustig, donker dashboard; het voelt alleen meer als VvV en
iets meer als OSRS.

### Palet
Contrast gemeten met de WCAG-formule op het paneel (`#17130f`). Tekst moet ≥ 4,5:1, randen van
bedieningselementen ≥ 3:1.

| Token | Kleur | Gebruik | Contrast op paneel |
|---|---|---|---|
| `achtergrond` | `#0f0c0a` | pagina | n.v.t. |
| `paneel` | `#17130f` | kaarten, zijbalk | n.v.t. |
| `paneel-hoog` | `#211b16` | kaart in kaart, hover, dialoog | n.v.t. |
| `rand` | `#3a3028` | scheidingslijnen, kaartranden (decoratief) | 1,4:1 (mag, decoratief) |
| `rand-veld` | `#74665a` | randen van invoervelden, schakelaars, secundaire knoppen | 3,3:1 ✅ |
| `tekst` | `#efe9e1` | gewone tekst, titels | 15,3:1 ✅ |
| `tekst-2` | `#bcb1a3` | secundaire tekst | 8,8:1 ✅ |
| `tekst-3` | `#9d9183` | hulptekst, labels | 6,0:1 ✅ |
| `goud` | `#d4ae3b` | merk, primaire knop, actief menu-item, focusrand | 8,7:1 ✅ |
| `goud-licht` | `#e8c75c` | hover primaire knop, links | 11,2:1 ✅ |
| `schild` | `#4a1405` | merkvlak: kop van de zijbalk, kop van de inlogpagina, hero van het overzicht | tekst erop 12,5:1, goud erop 7,1:1 ✅ |
| `reeks` | `#b8902a` | grafieken (één reeks) | 6,2:1 ✅ |

Zwart (`#14100c`) op een gouden knop: 8,9:1 ✅.

**Regels voor goud:** goud is voor het merk en voor *de ene* primaire actie per scherm. Niet voor
waarschuwingen (dat is `let-op`), niet voor kopjes, niet voor gewone links in lopende tekst
(daar `goud-licht` met onderstreping). Wijnrood nooit als statuskleur, zodat het niet met `fout`
verward wordt.

### Statuskleuren
Vaste tokens in plaats van de 52 losse Tailwind-kleuren. Elke status heeft een tekstkleur, een zacht
vlak (10% dekking) en altijd een icoon of woord erbij.

| Token | Kleur | Betekenis | Contrast op paneel | Icoon |
|---|---|---|---|---|
| `goed` | `#5fcf8a` | online, gelukt, loopt, goedgekeurd | 9,5:1 | `CheckCircle2` |
| `let-op` | `#f0a04b` | testmodus, te laat, wacht op jou | 8,7:1 | `AlertTriangle` |
| `fout` | `#f47a80` | offline, mislukt, afgekeurd, gevaarlijke knop | 7,0:1 | `XCircle` |
| `info` | `#72b8f0` | ter info, gepland | 8,6:1 | `Info` |
| `neutraal` | `tekst-2` | afgelopen, nog niet, standaard | 8,8:1 | geen |

De gevaarknop wordt `fout` als rand en tekst (ghost) en pas in de bevestigingsdialoog een gevuld
rood vlak. Zo schreeuwt "Toegang intrekken" niet meer in de lijst (zie de oude screenshot van
Gebruikers op mobiel).

### Typografie
Inter blijft (goed leesbaar, cijfers met `tabular-nums`). Een vaste schaal in plaats van losse maten:

| Rol | Maat / regelhoogte | Gewicht | Gebruik |
|---|---|---|---|
| Paginatitel | 28 / 34 (mobiel 24) | 600 | één per pagina |
| Sectiekop | 18 / 26 | 600 | tabbladen-inhoud, groepen |
| Kaarttitel | 15 / 22 | 600 | `Kaart` |
| Tekst | 14 / 22 | 400 | standaard |
| Hulptekst | 13 / 20 | 400 | uitleg onder velden en kaarten (nu 12) |
| Label/badge | 12 / 16 | 500 | veldlabels, badges, tabelkoppen |
| Kerncijfer | 30 / 36 | 600 | `Kerncijfer`, met `tabular-nums` |

Geen hoofdletters met letterspatiëring meer (de "LIVE TOP 5"-kop is de laatste); kopjes in gewone
zinsvorm. Getallen altijd met `formatteerGetal` (1.234.567).

### Ruimte, vorm en diepte
- **Ruimte:** schaal van 4 px (4, 8, 12, 16, 24, 32, 48). Kaart-padding 20/24, ruimte tussen kaarten 24,
  tussen formuliervelden 16.
- **Radius:** `rounded-lg` (8) voor velden en knoppen, `rounded-xl` (12) voor kaarten en dialogen,
  `rounded-full` alleen voor badges en avatars. Nu staan 8 en 12 door elkaar voor hetzelfde vlak.
- **Diepte:** geen schaduwen op kaarten (donker thema); diepte via `paneel` → `paneel-hoog`.
  Alleen dialogen en het zijpaneel krijgen een schaduw en een donkere overlay.
- **Knopmaten:** `normaal` 40 px hoog (44 op mobiel), `klein` 32 px voor acties in tabellen op
  desktop.

### Iconen en beeld
- Lucide-lijniconen, 16 px in tekst en knoppen, 20 px in het menu, lijndikte 2. Geen emoji in de UI
  (ook niet de medailles in de live top).
- Plaatsen 1 t/m 3 krijgen een rondje in goud, zilver (`#c0c6cc`) en brons (`#c08457`) met het
  cijfer erin, in plaats van emoji.
- OSRS-plaatjes (bossen, items) waar ze iets toevoegen: een klein icoon van de boss of skill bij een
  event, uit de OSRS Wiki, met `alt`-tekst. Alleen als versiering naast de naam, nooit in plaats van.

### Merkmomenten
Op drie plekken mag het meer "VvV" zijn, verder blijft het rustig:
1. **Inlogpagina:** schild groot, `schild`-vlak met een fijne gouden rand.
2. **Kop van de zijbalk:** logo op een smal `schild`-vlak.
3. **Hero van het overzicht:** begroeting en status op `schild`, de rest van de pagina neutraal.

### Donker en licht
Alleen donker. Staff gebruikt het dashboard vooral 's avonds naast Discord, en een tweede thema
verdubbelt het testwerk. De tokens zijn zo opgezet dat een licht thema later kan door alleen de
waarden in `globals.css` te wisselen.

### Beweging
Alleen korte overgangen (150 ms) voor hover, tabbladen en het openen van een paneel (200 ms,
ease-out). `prefers-reduced-motion` blijft alles uitzetten.

---

## 7. UX-copy

| Waar | Nu | Voorstel | Waarom |
|---|---|---|---|
| Instellingen (6×) | Opslaan | Functies opslaan · Kanalen opslaan · … | Je weet welk blok je bewaart |
| Prijzenlijst | Terug | Toch niet uitgekeerd | "Terug" klinkt als navigeren |
| Voorstel | Ander voorstel | Overslaan | Het X-icoon zegt al "weg"; korter |
| Knop tijdens versturen | Bezig… | Label blijft staan + spinner | Knop verspringt niet; je ziet nog wat je deed |
| Lege tabel (standaard) | Nog niets om te tonen. | Per tabel: wat het is + hoe je begint, bv. "Nog geen events. Maak er een met *Nieuw event* of keur een voorstel goed." | Lege staat wijst de weg |
| Bingo verwijderen | (geen bevestiging) | "Winterbingo verwijderen? De kaart, teams en 23 inzendingen gaan weg. Dit kun je niet terugdraaien." Knoppen: *Bingo verwijderen* / *Bewaren* | Gevolg en actie in de knop |
| Toegang intrekken | (geen bevestiging) | "Toegang van tjarles intrekken? tjarles kan dan direct niet meer inloggen. Je kunt later weer goedkeuren." | Zegt dat het terug te draaien is |
| Events, AI | Bericht met AI / Schrijf en plaats | Bij het event: *Extra bericht met AI…* → "Plaatsen in #events" | Kanaal in de knop |
| Status-chip | Sync 9 uur geleden | WOM-sync 9 uur geleden | "Sync" alleen is vaag |
| Verbindingen & taken | — | Status | Korter, en klopt beter met wat er staat |

Toon blijft zoals nu: je-vorm, kort, OSRS-termen ongewijzigd (zie `.agents/skills/vvv-osrs-copy`).

---

## 8. Plan in stappen

Elke stap is één PR naar `main`, los te reviewen. Na elke stap: `npm run lint && npm run typecheck &&
npm test` en een axe-scan op de geraakte pagina's.

### P0: eerst, want het voorkomt fouten
1. **Bevestigen en herstellen**: nieuwe `Bevestig`-dialoog in `components/ui.tsx` (native `<dialog>`).
   Gebruiken bij: bingo verwijderen/stoppen, plaatje verwijderen, template verwijderen, event
   annuleren, toegang intrekken. Teksten uit hoofdstuk 7.
   *Klaar als:* geen enkele destructieve actie meer met één klik; Esc en focus werken.
2. **Formulierfouten per veld**: `ActieResultaat` uitbreiden met `velden?: Record<string, string>`;
   `ActieFormulier` zet `aria-invalid`/`aria-describedby` en focust het eerste foute veld. `Melding`
   krijgt de juiste rol.

### P1: structuur en overzicht
3. **Designsysteem aanvullen**: palet, statuskleuren, typografie-schaal, radius en knopmaten uit
   hoofdstuk 6 in `globals.css`, en alle hardcoded statuskleuren vervangen. Merkmomenten (inlog,
   zijbalk, hero) in dezelfde PR, zodat de nieuwe kleuren in één keer zichtbaar zijn. Nieuwe componenten: `Tabbladen` (links met
   `?tab=`, zodat terug-knop en delen werken), `Schakelaar`, `Knop` met maat `klein` en variant
   `ghost`. `Status`-pil op het overzicht vervangen door `Badge`.
4. **Menu opnieuw indelen**: groepen uit hoofdstuk 3, tellers per item (één query in de layout,
   hergebruik `laadAandacht`), onderbalk op mobiel, "Verbindingen & taken" → "Status".
5. **"Nu nodig" als inbox**: nieuwe aandachtspunten: bingo-inzendingen te beoordelen, voorstellen
   klaar, prijzen uit te keren, rank-ups af te vinken. Elk met een directe knop. Pure logica in
   `lib/domein/aandacht.ts` met tests.
6. **Events in tabbladen**: *Lopend* (live top 10 per event, met de actie "Extra bericht met AI"
   per kaart), *Voorstellen* (met teller), *Planning* (zoeken + tabel). "Nieuw event" als knop
   rechtsboven die een zijpaneel opent (op mobiel volledig scherm). Event-soort als Badge.
7. **Bingo-detail in tabbladen**: stappenbalk bovenaan; *Beoordelen* (standaard als er twijfels
   zijn), *Kaart en stand*, *Inzendingen*, *Opzet* (tegels, AI-voorstel, plaatje, teams,
   instellingen). Start-knop blijft in de kop, met de lijst "Nog te doen" ernaast.
8. **Instellingen met subnavigatie**: tabs *Algemeen* (functies, naam en prefix), *Kanalen en
   tijden*, *Rank-ladder*, *Events* (BOTW/SOTW), *AI*. Eén formulier per tab, knop met naam,
   waarschuwing bij weggaan met niet-opgeslagen wijzigingen. Rank-ladder: één "Ladder opslaan" in
   plaats van een knop per rij.

### P2: verfijnen
9. **Winnaars en prijzen**: tab *Uit te keren* bovenaan met teller; afgevinkt gaat naar de
   geschiedenis.
10. **Teksten**: zoekveld, filter "alleen aangepast", editors dichtgeklapt met voorbeeld van de
    eerste regel, "terug naar standaard" per tekst.
11. **Datum en tijd**: NL-voorbeeld onder elk datumveld (`toonTijd`), 24-uursklok; overweeg een
    eigen kiezer als de native velden in Chrome-EN storend blijven.
12. **Laden en fouten**: `loading.tsx` met skeletons voor Overzicht, Leden, Events, Bingo;
    `error.tsx` met uitleg en "Opnieuw proberen".
13. **Kleine toegankelijkheid**: medailles als getal + `sr-only`, hulptekst 13 px, klikzones 44 px
    op mobiel, `role`-attributen in `Tabel`, tegelnamen als tekst in de bingokaart.
14. **Lege staten en knopteksten**: alle teksten uit hoofdstuk 7.

### Wat we bewust niet doen
- Geen licht thema: staff gebruikt het 's avonds, en het donkere thema past bij Discord.
- Geen nieuwe pagina's voor functies die er niet zijn; dit plan herordent wat er al is.
- Geen andere UI-bibliotheek: de eigen componenten in `ui.tsx` zijn klein genoeg om uit te breiden.

---

## 9. Afhankelijkheden

- PR #12, #17 en #18 eerst mergen; stap 4 tot en met 9 bouwen op hun pagina's.
- Stap 3 (componenten) vóór 6, 7 en 8 (tabbladen, schakelaar).
- Stap 5 vóór 4 (tellers in het menu gebruiken dezelfde aandachtspunten).
- Screenshots voor en na per stap in de projectmap onder `dashboard-redesign/`.
