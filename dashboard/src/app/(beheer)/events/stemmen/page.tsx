import type { Metadata } from "next";

import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Emoji } from "@/components/DiscordTekst";
import { StemEventOpsteller } from "@/components/StemEventOpsteller";
import { StemKnoppen, Stemmen, Winnaar } from "@/components/StemUitslag";
import { Badge, Kaart, PaginaKop, Tabel } from "@/components/ui";
import { verwijderStemOptie } from "@/lib/acties-berichten";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { groepeer } from "@/lib/domein/stemevent";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Stemmen" };

/** Leden laten kiezen wat het volgende event wordt: stembericht samenstellen, stemmen tellen, winnaar plannen. */
export default async function StemmenPagina() {
  await vereisBeheerder();
  const [verzonden, opties, emojis] = await Promise.all([data.verzondenBerichten(200), data.stemOpties(), data.serverEmojis()]);
  const stemevents = verzonden.filter((b) => b.opties?.length).slice(0, 10);

  return (
    <>
      <PaginaKop titel="Stemmen"
        uitleg="Laat leden kiezen wat het volgende event wordt. De bot zet zelf één reactie per optie onder het stembericht; leden hoeven alleen te klikken. Wint een boss of skill, dan plan je hem met één klik." />

      {stemevents.length > 0 && (
        <Kaart titel="Laatste stemevents" className="mb-6">
          <Tabel koppen={["Wanneer", "Stembericht", "Status", "Stemmen", ""]}>
            {stemevents.map((b) => (
              <tr key={b.id}>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(b.created_at, "kort")}</td>
                <td className="font-medium">{b.titel}{b.door && <div className="text-xs font-normal text-tekst-3">door {b.door}</div>}</td>
                <td>{b.message_id ? <Badge soort="goed">geplaatst</Badge> : <Badge soort="waarschuwing">wacht op bot</Badge>}</td>
                <td><Stemmen bericht={b} /><Winnaar bericht={b} /></td>
                <td className="text-right"><StemKnoppen bericht={b} /></td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      )}

      <Kaart titel="Nieuwe poll" uitleg="Kies de opties, Gemini schrijft het bericht en jij past het aan voordat het verstuurd wordt.">
        <Link href="/berichten?stemmen=ja" className="knop-primair">Poll laten schrijven</Link>
        <details className="mt-5 border-t border-paneel-rand pt-4">
          <summary className="cursor-pointer text-sm text-tekst-2 hover:text-white">Zelf samenstellen, zonder Gemini</summary>
          <div className="mt-4"><StemEventOpsteller catalogus={opties} serverEmojis={emojis} /></div>
        </details>
      </Kaart>

      <Kaart titel="Optielijst beheren" className="mt-6">
        <details>
          <summary className="cursor-pointer text-sm text-tekst-2 hover:text-white">
            {opties.length} opties in {groepeer(opties).length} groepen. Opties die je niet meer gebruikt, kun je hier weghalen.
          </summary>
          <div className="mt-4 flex flex-col gap-4">
            {groepeer(opties).map((g) => (
              <div key={g.groep}>
                <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-tekst-2">{g.groep}</div>
                <ul className="flex flex-wrap gap-1.5">
                  {g.opties.map((o) => (
                    <li key={o.id}>
                      <ActieFormulier actie={verwijderStemOptie} className="inline-flex items-center gap-1.5 rounded-full border border-paneel-rand py-0.5 pl-3 pr-1 text-sm">
                        <input type="hidden" name="id" value={o.id} />
                        <Emoji tekst={o.emoji} /> {o.naam}
                        <Knop variant="ghost" klein bevestig={{
                          vraag: `${o.naam} uit de lijst halen?`,
                          uitleg: "Berichten die al geplaatst zijn, blijven zoals ze zijn. Je kunt de optie later opnieuw toevoegen.",
                          ja: "Weghalen", nee: "Laten staan",
                        }}><span className="sr-only">{o.naam} weghalen</span><span aria-hidden>×</span></Knop>
                      </ActieFormulier>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
      </Kaart>
    </>
  );
}
