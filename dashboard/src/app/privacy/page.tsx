import type { Metadata } from "next";
import Link from "next/link";

import { Blok, Contact, JuridischKader } from "@/components/JuridischKader";

export const metadata: Metadata = { title: "Privacybeleid" };

const lijst = "list-disc space-y-1 pl-5 marker:text-goud-diep";

export default function PrivacyPagina() {
  return (
    <JuridischKader titel="Privacybeleid">
      <p>
        De VvV-bot is de Discord-bot van Vrienden van Varrock, een Old School RuneScape-clan. Hij regelt
        ranks, felicitaties, events en bingo&apos;s in onze Discord-server. Hieronder lees je welke gegevens de
        bot daarvoor bewaart, waar die staan en hoe je ze kunt laten aanpassen of verwijderen.
      </p>

      <Blok titel="Wie is verantwoordelijk">
        <p>
          De bot wordt beheerd door de staff van Vrienden van Varrock. Het is een hobbyproject van de clan, geen
          bedrijf. We verkopen niets en we verkopen of verhuren je gegevens aan niemand.
        </p>
      </Blok>

      <Blok titel="Welke gegevens de bot bewaart">
        <ul className={lijst}>
          <li>
            <strong className="text-tekst">Discord:</strong> je Discord-ID, je gebruikers- en weergavenaam en je
            rollen in de server. Die zijn nodig om je te herkennen, je te kunnen noemen en om te weten wie staff is.
            Van iedereen in de server bewaart de bot ook de datum van binnenkomst, om te kunnen voorstellen welke RSN
            bij je hoort. Verlaat je de server, dan verdwijnt je naam uit die lijst. Jij of staff kan alvast een RSN bij je
            Discord-account zetten als die nog niet in de clan zit, en aangeven dat een voorgestelde RSN niet klopt.
            Die twee gaan 30 dagen na het invullen weg als je dan niet meer in de server zit.
          </li>
          <li>
            <strong className="text-tekst">RuneScape:</strong> je RSN (en eventuele alts), eerdere RSN&apos;s, de
            datum dat je bij de clan kwam, je rank en de geschiedenis daarvan, en wat staff over je account noteert
            (zoals een eigen niveau, een notitie of welk lid je op weg helpt als je nieuw bent).
          </li>
          <li>
            <strong className="text-tekst">Stats:</strong> levels, XP, boss-KC, EHB en EHP. Die haalt de bot op bij
            Wise Old Man, dat ze weer uit de openbare OSRS-hiscores haalt.
          </li>
          <li>
            <strong className="text-tekst">Events en bingo:</strong> je deelname, scores, teamindeling en gewonnen
            prijzen, en de screenshots die je inlevert (ook als je RuneLite-plugin Dink ze instuurt). Bij een screenshot bewaren we ook wat erop te lezen was
            (RSN, tijd, items), een controlegetal om dubbele inzendingen te herkennen en het oordeel van staff.
          </li>
          <li>
            <strong className="text-tekst">Clanpot:</strong> wat je aan de clanpot geeft of eruit krijgt, met je naam, het
            bedrag en de reden, en de screenshot van je donatie met wat daarop te lezen was. In het dashboard ziet alleen
            staff dat; een bericht in het spaarpotkanaal kan je naam en het bedrag noemen.
          </li>
          <li>
            <strong className="text-tekst">Voorbeeldteksten:</strong> staff kan een kanaal kiezen waaruit de bot oude
            aankondigingen overneemt, zodat Google Gemini in de stijl van de clan schrijft. Alleen de tekst wordt bewaard, zonder wie hem
            schreef. Een naam die in de tekst zelf staat, blijft wel staan.
          </li>
          <li>
            <strong className="text-tekst">Logboek:</strong> wat de bot en staff hebben gedaan, bijvoorbeeld &quot;rank
            aangepast door …&quot;. Daar kan je naam of RSN in staan.
          </li>
          <li>
            <strong className="text-tekst">Verzendlog:</strong> de berichten en DM&apos;s die de bot zelf verstuurt, met
            het kanaal of de ontvanger. Staff kan die in het dashboard teruglezen. Wat jij naar de bot stuurt, komt er
            niet in. Een regel blijft staan als het bericht in Discord wordt weggehaald. Na 90 dagen wist de bot hem.
          </li>
          <li>
            <strong className="text-tekst">Ledenomgeving op vriendenvv.nl:</strong> log je daar in met Discord, dan
            vragen we alleen wie je bent (je Discord-ID). We bewaren dat ID bij je inlogsessie, die na 90 dagen of bij
            uitloggen vervalt, en de bot houdt bij welke Discord-ID&apos;s een clanrol hebben. Een Discord-wachtwoord
            of -token bewaren we niet. Ingelogde clanleden zien daar wie aan de clanpot gaf (je RSN, of zonder koppeling je Discordnaam), hoeveel en wanneer.
          </li>
          <li>
            <strong className="text-tekst">Dashboard-accounts</strong> (alleen staff): gebruikersnaam, de
            Discord-koppeling waarmee je inlogt met het e-mailadres van je Discord-account, en of je account is goedgekeurd.
          </li>
        </ul>
        <p>
          De bot leest berichten in de server om commando&apos;s en ingeleverde screenshots te herkennen. Gewone
          chatberichten slaat hij niet op, behalve de voorbeeldteksten hierboven. Accepteer je de regels, dan krijg je een rol en bewaart hij je RSN. Bij polls telt hij alleen hoeveel stemmen elke optie kreeg.
        </p>
      </Blok>

      <Blok titel="Waarvoor we ze gebruiken">
        <ul className={lijst}>
          <li>Je Discord-account koppelen aan je RSN.</li>
          <li>Rank-ups uitrekenen en aan staff doorgeven, en 99&apos;s en maxed accounts feliciteren.</li>
          <li>Events, bingo&apos;s en drop-events draaien: standen bijhouden, screenshots controleren, winnaars bepalen.</li>
          <li>Je welkom heten als je de server binnenkomt.</li>
          <li>Je een DM sturen als je een nieuwe rank krijgt of een event wint, of als staff je een bericht wil sturen. Die DM&apos;s staan 90 dagen in het verzendlog.</li>
          <li>De clan en zijn events laten zien op de openbare clanwebsite.</li>
          <li>Clanleden toegang geven tot de ledenomgeving van die website.</li>
          <li>Staff laten zien wat er gebeurt en fouten opsporen.</li>
        </ul>
        <p>
          We doen dit omdat het nodig is om de clan en zijn events te organiseren. Dat is ons gerechtvaardigd
          belang, en je kiest er zelf voor om lid te zijn en mee te doen.
        </p>
      </Blok>

      <Blok titel="Waar de gegevens staan en wie ze verwerkt">
        <ul className={lijst}>
          <li>
            <strong className="text-tekst">Supabase</strong> (database en opslag van screenshots), in een
            datacenter in Ierland. De screenshots staan in een afgeschermde opslag, niet openbaar.
          </li>
          <li>
            <strong className="text-tekst">Railway</strong> draait de bot zelf en bewaart elke nacht een back-up van de
            database, zonder screenshots. Die staat in een afgeschermde opslag en verdwijnt na 30 dagen.
          </li>
          <li><strong className="text-tekst">Vercel</strong> draait het beheerdashboard voor staff en de ledenlogin.</li>
          <li>
            <strong className="text-tekst">ChatGPT Sites</strong> (OpenAI) host de clanwebsite. Ben je daar ingelogd,
            dan verwerkt die je sessiecookie.
          </li>
          <li>
            <strong className="text-tekst">Google Gemini</strong> leest ingeleverde screenshots (welk item, welke
            RSN, welke tijd) en schrijft sommige berichtjes, zoals een felicitatie. Gemini krijgt daarvoor de
            screenshot of de feiten die in het bericht komen, zoals je RSN en Discord-mention. Google verwerkt dat
            volgens de voorwaarden van de Gemini API.
          </li>
          <li>
            <strong className="text-tekst">Wise Old Man</strong>: de bot vraagt daar stats op met je RSN.
          </li>
          <li><strong className="text-tekst">Discord</strong>: alles wat de bot plaatst, staat ook bij Discord.</li>
        </ul>
        <p>
          Sommige van deze diensten zitten buiten de EU of gebruiken onderaannemers daarbuiten. Ze werken met hun
          eigen privacyvoorwaarden.
        </p>
      </Blok>

      <Blok titel="Wie erbij kan">
        <p>
          Alleen staff met een goedgekeurd account kan in het dashboard bij de gegevens. Wat de bot in Discord
          plaatst, zoals rank-ups, standen en uitslagen, is zichtbaar voor wie in dat kanaal kan kijken.
        </p>
        <p>
          Op de openbare clanwebsite (vriendenvv.nl) kan iedereen de ledenlijst zien (je RSN en sinds wanneer je lid
          bent), de events met hun stand en uitslag (met je
          RSN, score en prijs), de hall of fame (ook wie de rank Berserker of Gnome child heeft), de winnaars van Wheel of Pets met hun pets, wie er deze en vorige maand een 99 haalde, max werd of bij de clan kwam, de bingokaart met de stand per team en het totaalbedrag in de clanpot.
          Discord-gegevens en wie er aan de clanpot heeft gegeven of eruit kreeg, staan daar niet. Ingelogde clanleden zien
          in de ledenomgeving van elkaar ook de rank, de volgende rank-up met datum en de gewonnen events. Aan welke events je meedeed, zie je daar alleen van jezelf.
        </p>
      </Blok>

      <Blok titel="Hoe lang we ze bewaren">
        <p>
          Behalve het verzendlog (na 90 dagen) en de gegevens voor het voorstellen van een RSN (hierboven) verwijdert de bot
          gegevens niet automatisch. Inlogsessies voor de ledenomgeving en de lijst van wie erin mag, worden ook vanzelf
          opgeschoond.
          Ze blijven staan zolang de clan ze nodig heeft voor ranks, diensttijd en de geschiedenis van events en bingo&apos;s. Als je de clan verlaat, krijg je de status
          &quot;vertrokken&quot; en worden er geen rank-ups meer voor je berekend. Je gegevens blijven dan bewaard,
          zodat je diensttijd klopt als je terugkomt. Uit de openbare ledenlijst verdwijn je dan; je RSN kan wel in oude
          uitslagen en de hall of fame blijven staan. Wil je dat ze eerder weg zijn, vraag het ons. In de back-ups staan ze dan nog zo&apos;n 30 dagen.
        </p>
      </Blok>

      <Blok titel="Jouw rechten">
        <p>
          Je mag vragen welke gegevens we van je hebben, ze laten verbeteren of laten verwijderen, en bezwaar maken
          tegen het gebruik ervan. Je koppeling haal je zelf weg met <code className="text-tekst">/ontkoppel</code>.
          Voor al het andere: neem contact op, dan regelen we het zo snel mogelijk en in elk geval binnen een maand.
          Als we je gegevens verwijderen, kan de bot je daarna niet meer automatisch ranken of in events meetellen.
        </p>
        <p>
          Kom je er met ons niet uit, dan kun je een klacht indienen bij de{" "}
          <a href="https://autoriteitpersoonsgegevens.nl" className="text-merk hover:underline">
            Autoriteit Persoonsgegevens
          </a>.
        </p>
      </Blok>

      <Blok titel="Cookies">
        <p>
          Deze pagina en de voorwaarden zetten geen cookies. Het dashboard gebruikt een inlogcookie voor staff, en de
          ledenlogin gebruikt cookies om je ingelogd te houden. Er zijn geen cookies voor reclame of statistieken.
        </p>
      </Blok>

      <Blok titel="Contact">
        <Contact />
      </Blok>

      <Blok titel="Wijzigingen">
        <p>
          Gaat de bot andere gegevens gebruiken, dan passen we dit beleid aan en zetten we de datum bovenaan
          bij. Lees ook de <Link href="/voorwaarden" className="text-merk hover:underline">gebruiksvoorwaarden</Link>.
        </p>
      </Blok>
    </JuridischKader>
  );
}
