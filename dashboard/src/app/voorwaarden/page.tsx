import type { Metadata } from "next";
import Link from "next/link";

import { Blok, Contact, JuridischKader } from "@/components/JuridischKader";

export const metadata: Metadata = { title: "Gebruiksvoorwaarden" };

const lijst = "list-disc space-y-1 pl-5 marker:text-goud";

export default function VoorwaardenPagina() {
  return (
    <JuridischKader titel="Gebruiksvoorwaarden">
      <p>
        Deze voorwaarden gelden als je de VvV-bot gebruikt in de Discord-server van Vrienden van Varrock: commando&apos;s,
        knoppen, je RSN koppelen, of meedoen aan events, bingo&apos;s en drop-events. Door de bot te gebruiken ga je
        hiermee akkoord.
      </p>

      <Blok titel="Wat de bot is">
        <p>
          Een gratis hobbyproject van de clan. Hij is niet van Jagex en niet van Discord en wordt door geen van
          beide gesteund. Old School RuneScape en RuneScape zijn merken van Jagex Ltd.
        </p>
      </Blok>

      <Blok titel="Regels">
        <ul className={lijst}>
          <li>De regels van Discord, van Jagex en van onze clan blijven gewoon gelden.</li>
          <li>Koppel alleen je eigen RSN&apos;s.</li>
          <li>Lever alleen echte screenshots in. Bewerkte of andermans screenshots kunnen je uitsluiten van een event.</li>
          <li>Probeer de bot niet te misbruiken, te overbelasten of om de controles heen te werken.</li>
        </ul>
        <p>Staff kan je bij misbruik uitsluiten van de bot of van events.</p>
      </Blok>

      <Blok titel="Events en prijzen">
        <p>
          De bot rekent standen en winnaars uit en leest screenshots met hulp van AI. Dat kan een keer misgaan.
          Staff kijkt twijfelgevallen na en heeft bij een event het laatste woord. Prijzen worden in-game door staff
          uitgedeeld en zijn geen recht dat je kunt opeisen.
        </p>
      </Blok>

      <Blok titel="Geen garanties">
        <p>
          We doen ons best, maar de bot kan storingen hebben, fouten maken of afhankelijk zijn van diensten als
          Wise Old Man die even niet werken. We kunnen functies aanpassen, pauzeren of stoppen. Voor zover de wet
          dat toelaat, zijn we niet aansprakelijk voor schade door het gebruik van de bot.
        </p>
      </Blok>

      <Blok titel="Je gegevens">
        <p>
          Welke gegevens de bot gebruikt en hoe je ze laat verwijderen, staat in het{" "}
          <Link href="/privacy" className="text-goud-licht hover:underline">privacybeleid</Link>.
        </p>
      </Blok>

      <Blok titel="Wijzigingen">
        <p>
          We kunnen deze voorwaarden aanpassen. De datum bovenaan laat zien wanneer dat voor het laatst gebeurde.
          Gebruik je de bot daarna, dan gelden de nieuwe voorwaarden.
        </p>
      </Blok>

      <Blok titel="Contact">
        <Contact />
      </Blok>
    </JuridischKader>
  );
}
