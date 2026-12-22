# Plan: nieuw ontwerp en nieuwe indeling van het dashboard

22 december 2026. Goedgekeurd door Patrick op 22 december, in het licht. Het gaat over de indeling én over
een nieuw uiterlijk voor alle schermen. Het vervangt het plan van 18 december. Schetsen: projectmap `dashboard-redesign/nieuwe-indeling/`.

**Bekeken:** de code van alle schermen op `main` (tot en met PR 45) en de screenshots van 18 tot en met 21 december. Ik heb niet
in het echte dashboard geklikt, want daar kan ik niet inloggen. De schetsen zijn getekend met verzonnen namen en getallen.

## 1. Kort

Het dashboard is ingedeeld naar hoe het gebouwd is: elke functie kreeg een eigen tabblad. Daardoor moet je weten wáár iets
zit. In het voorstel is het ingedeeld naar wat je komt doen:

1. **Een nieuw, licht ontwerp** met een wijnrode kop, grote titels en een eigen kleur per eventsoort.
2. **Overzicht wordt je takenlijst**, met de laatste vijf wijzigingen ernaast.
3. **Events is één kopje voor alle soorten.** Bingo is een soort, net als BOTW, SOTW, drops, een los event en een stemming.
   Events gaat van acht naar vier tabbladen.
4. **Maken links, zien rechts.** Je vult links in en ziet rechts meteen het bericht zoals het in Discord komt.
5. **Eén nakijkscherm** voor alle screenshots, met steeds vanzelf de volgende.
6. **Nooit meer dan twee menurijen**, en elke instelling staat op één plek.

De navigatie bovenin met vijf onderdelen blijft, net als "eventzaken bij Events" en "AI alleen voor de eigenaar".

## 2. Wat er nu rommelig is

| Probleem | Waar je het merkt | Ernst |
|---|---|---|
| Acht tabbladen onder Events door elkaar: fases (Lopend, Voorstellen, Alle events), soorten (Bingo, Stemmen), resultaten (Prijzen, Leaderboard) en Instellingen | Een lopende bingo staat niet onder "Lopend". Op een telefoon zie je vier van de acht tabbladen | Hoog |
| Tot drie rijen menu's | Bot, dan Instellingen, dan Kanalen. Ook bij Leden, Berichten, AI en een bingo | Hoog |
| Werk dat op je wacht staat op veel plekken | Bingo-screenshots per bingo, drops per event, daarnaast prijzen en rank-ups. "Nu nodig" linkt ernaartoe, maar je springt steeds heen en weer | Hoog |
| Instellingen verspreid | Aan/uit van events bij Events, maar het kanaal #events bij Bot. De schermen verwijzen naar elkaar in de tekst | Hoog |
| Bingo-opzet is één lang scherm | Tegels, plaatje, teams, teamleden en instellingen door elkaar; de kaartgrootte staat onderaan | Hoog |
| Wat de bot zegt staat op vier plekken | Berichten, Teksten, AI-opdrachten en "Extra bericht met AI" bij een event | Middel |
| Dezelfde actie dubbel in beeld | Op Events staan "Nieuw" en "Nieuw event" tegelijk, allebei goud | Middel |
| Veel uitleg voor je bij de inhoud bent | Op Events begint de inhoud op 270 px hoogte (laptop) en 406 px (telefoon) | Middel |
| Meerdere knoppen Opslaan per scherm | Instellingen heeft er vier onder elkaar bij Algemeen | Middel |

**Wat goed werkt en blijft:** "Nu nodig", zoeken met Ctrl K, de ledenkaart die van rechts inschuift, de duidelijke
Nederlandse teksten en het wijnrood en goud van het schild.

## 3. Voorbeelden

| Voorbeeld | Wat ik overneem |
|---|---|
| [Linear, Triage](https://linear.app/docs/triage) | Eén inbox voor alles wat binnenkomt. Je opent iets en kiest: accepteren, afwijzen of later, ook met één toets. Dit wordt het scherm Nakijken |
| [Shopify, navigatie voor beheerapps](https://shopify.dev/docs/apps/design-guidelines/navigation) | Eén doel en één hoofdknop per pagina. Tabbladen spaarzaam. Korte zelfstandige naamwoorden in het menu |
| [Shopify, lay-out](https://shopify.dev/docs/apps/design-guidelines/layout) | Instellingen met de naam links en het veld rechts. Hooguit één statuslabel per rij |
| [Nielsen Norman Group, tabbladen](https://www.nngroup.com/articles/tabs-used-right/) | Hoe minder tabbladen hoe beter, niet stapelen. Tabbladen die buiten beeld vallen worden slecht gevonden |
| [Apollo, dashboard van een Discord-eventbot](https://apollo.fyi/news/dashboard-launch) | Alle events bij elkaar, een detailscherm per event, en concepten die je later afmaakt |
| [RNG Bingo, bingotool met beheerpaneel](https://rng-bingo-www.pages.dev/) | Een teller "te beoordelen" en de context van het event naast de inzending |

Van MEE6 en Dyno, de bekendste Discord-bots, heb ik geen bruikbare beschrijving van het dashboard gevonden zonder in te
loggen. Daar steunt dit plan dus niet op. Van Apollo en RNG Bingo heb ik alleen de openbare pagina's gelezen.

## 4. Nieuwe indeling

```
Overzicht     takenlijst, laatst gewijzigd, nu bezig, clan
              (opent ook: Nakijken)

Events        Alle events · Prijzen · Leaderboard · Instellingen

Leden         Leden · Ranks · Rank-ladder

Berichten     Plaatsen · Geplaatst · Vaste teksten

Bot           Status · Instellingen · AI (eigenaar) · Logboek · Gebruikers (admin)
```

### Waar alles heen gaat

| Nu | Straks |
|---|---|
| Events: Lopend, Alle events | Eén lijst **Alle events** met een agenda erboven en groepen: Wacht op jou, Loopt en gepland, Afgelopen |
| Events: Voorstellen | Weg. Dat is al gebouwd in PR 50 en wacht op je akkoord |
| Events: Bingo en Stemmen | In dezelfde lijst, met filters BOTW, SOTW, Drop, Bingo, Los en Stemming |
| Bingo beoordelen en drop-screenshots nakijken | **Nakijken**, vanaf Overzicht. Vanuit een event open je hetzelfde scherm, gefilterd op dat event |
| Rank-ups | **Ranks**: rank-up geven, rank te hoog, nurse zonder main. Komende rank-ups zijn een filter |
| Leden: Niveaus en Naamwijzigingen | Weergaven van de ledenlijst, geen tabbladen |
| Bot > Instellingen > Rank-ladder | Leden > Rank-ladder |
| Bot > Teksten | Berichten > Vaste teksten |
| Kanalen #events en #bingo | Events > Instellingen |
| Bot opent op Instellingen | Bot opent op Status: werkt alles? |

Oude links blijven werken en sturen je door, ook links die al in Discord staan.

## 5. De nieuwe stijl

| Onderdeel | Keuze |
|---|---|
| Achtergrond | Licht en warm (`#f5f2f0`) met witte vlakken. Donker kan met dezelfde opbouw; zie de twee donkere schetsen |
| Kop | Wijnrood uit het schild (`#5a170a`), met de paginatitel groot en de tabbladen ernaast |
| Goud | Alleen voor "Nieuw", de tellers, waar je bent en de bewaarbalk |
| Hoofdknop | Wijnrood, één per scherm: het eerstvolgende dat je moet doen |
| Letter | Archivo, breed en vet voor titels en cijfers, gewoon voor tekst. Leestekst 15 px |
| Vlakken | De titel staat buiten het vlak. Geen kaders in kaders |

**Elke eventsoort heeft één kleur en één icoon**, overal hetzelfde: BOTW rood, SOTW groen, drops blauw, bingo paars, los event roze,
stemming oranje. De naam staat er altijd bij, dus je hoeft de kleur niet te kennen.

### Vaste regels voor elk scherm

1. **Eerst wat op je wacht, dan wat loopt, dan wat klaar is.** Overal in die volgorde.
2. **Maken links, zien rechts.** Formulieren zijn genummerde vragen, met rechts het voorbeeld uit Discord en de knop.
3. **Twee menurijen, niet meer.** Open je één event, dan vervangen de tabbladen van dat event de tweede rij.
4. **Nieuw maak je op één plek:** de gouden knop in de balk, op elk scherm.
5. **Bewaren op één manier.** Een concept bewaart zichzelf. Bij instellingen verschijnt onderaan "1 wijziging nog niet bewaard".
6. **Dezelfde woorden overal:** Nakijken, Afvinken, Goedkeuren, Bewaren.

## 6. De schermen

### Overzicht
Bovenaan wat op je wacht, met het grootste werk als eerste. Rechtsboven meteen **Laatst gewijzigd**: de laatste vijf wijzigingen
uit het logboek, met wie het deed en wanneer. In- en uitloggen en automatische syncs staan er niet tussen. Daaronder twee blokken
naast elkaar: **Rank-ups** (wie, van welke naar welke rank, direct afvinken, en hoeveel er binnenkort aankomen) en **Nu bezig** (alles wat loopt). De clancijfers staan in de kop. Bij een storing komt die bovenaan de takenlijst.

### Events
De agenda laat zien wat loopt, wat overlapt en waar nog niets staat. Daaronder één lijst met alle soorten.

### Eén event
Elke soort heeft dezelfde opbouw: Stand, Berichten, Aanpassen. Rechts zie je wat de bot al plaatste en wat nog komt. Een los event zonder boss
of skill heeft geen stand; daar begint de pagina met Berichten.

### Nieuw event
Eerst de soort, dan titel, datum en prijzen. De vragen passen zich aan: bij een los event is een boss of skill niet verplicht, bij bingo ga je
door naar de kaart. De titel vul je zelf in. Dit bouwt voort op PR 50.

### Bingo opzetten
Vijf stappen: Kaart, Items, Teams, Kanalen, Starten. Je klikt een vakje aan en kiest het item ernaast. Loopt de bingo, dan zie je Nakijken,
Kaart en stand, Inzendingen en Opzet. Deze volgorde zit al in PR 49; dit plan geeft hem het nieuwe uiterlijk.

### Nakijken
Lijst, screenshot en beslissing naast elkaar. Na je keuze opent de volgende. Met G, A en L gaat het zonder muis.

### Leden
De lijst blijft staan terwijl je rechts iemand bekijkt.

### Ranks
Rank-up geven, rank te hoog en nurse zonder main onder elkaar. De bot verlaagt zelf nooit iemand.

### Berichten
Template kiezen, schrijven, zien, plaatsen: van links naar rechts.

### Bot
Opent met het antwoord op "werkt alles?". Daaronder de verbindingen en wat je de bot nu kunt laten doen.

### Instellingen
Onderwerpen links, instellingen rechts, één balk om te bewaren. Events > Instellingen werkt precies zo.

### Leaderboard
### Telefoon
De vijf onderdelen blijven bovenin en alle vier de tabbladen van Events passen in beeld. Een nieuw event maak je per vraag.

### Donker
Dezelfde schermen in het donker: [Overzicht](01-overzicht-donker.png) en [Events](02-events-donker.png).

## 7. Bouwen in stappen

Elke stap is één PR die los werkt, zodat het dashboard onderweg bruikbaar blijft.

| Stap | Wat | Omvang |
|---|---|---|
| 1 | De nieuwe stijl en vaste onderdelen (kop, lijst, knoppen, voorbeeld uit Discord, bewaarbalk), en de nieuwe menu-indeling met doorverwijzingen | Groot |
| 2 | Events: agenda en één lijst, de eventpagina, Nieuw event en de bingo-opzet | Groot |
| 3 | Nakijken voor bingo en drops, en het nieuwe Overzicht | Groot |
| 4 | Leden en Ranks | Middel |
| 5 | Alle instellingen naar hun nieuwe plek, met de bewaarbalk | Middel |
| 6 | Berichten, Vaste teksten en Bot > Status; alle schermen nalopen op telefoon, toetsenbord en leesbaarheid | Klein |

**Volgorde met het andere werk:** de andere onderdelen van je feedback (PR 46 tot en met 50) gaan eerst naar
`main`. Zij wijzigen deels dezelfde schermen, dus begint stap 1 pas daarna.

**Database:** voor dit ontwerp verwacht ik geen extra wijzigingen. PR 46, 49 en 50 hebben wel elk hun eigen databasewijziging. Voor "Later" bij Nakijken volstaat overslaan tijdens dezelfde ronde.

**Klaar als:** je elke taak uit de takenlijst in hooguit twee klikken opent, geen scherm meer dan twee menurijen heeft, alle
oude links werken en de tests, typecheck en lint slagen.

## 8. Keuzes die ik heb gemaakt

Bingo als gewone eventsoort en geen automatische voorstellen zijn jouw keuzes; die staan vast. Dit heb ik zelf gekozen. Ben je het er niet mee eens, zeg het dan voor de bouw begint.

- **Licht als basis.** Dat oogt frisser en is overdag beter leesbaar. Nadeel: 's avonds naast Discord is het feller.
- **De snelknoppen op het Overzicht vervallen**, omdat "Nieuw" nu op elk scherm in de balk staat. Je wilde ze eerder wel, dus zeg het als ze moeten blijven.
- **Teksten verhuizen van Bot naar Berichten**, zodat alles wat de bot zegt bij elkaar staat. De AI-pagina blijft apart, omdat alleen jij die mag zien.
- **Niveaus en Naamwijzigingen zijn geen tabbladen meer**, omdat je ze waarschijnlijk minder vaak opent. Dat is een inschatting; ik heb geen gebruikscijfers.
