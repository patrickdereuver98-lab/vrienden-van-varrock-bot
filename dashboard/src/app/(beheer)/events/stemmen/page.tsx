import type { Metadata } from "next";


import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { RegelActie } from "@/components/RegelActie";
import { StemKnoppen, Stemmen, Winnaar } from "@/components/StemUitslag";
import { Badge, Kaart, PaginaKop, Tabel } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import { vereisBeheerder } from "@/lib/auth";
import { verstuurOpnieuw } from "@/lib/acties-concept";
import * as data from "@/lib/data";
import { opnieuwKan } from "@/lib/domein/opnieuw";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Stemmen" };

/** Leden laten kiezen wat het volgende event wordt: stembericht samenstellen, stemmen tellen, winnaar plannen. */
export default async function StemmenPagina() {
  await vereisBeheerder();
  const [verzonden, ingepland] = await Promise.all([data.verzondenBerichten(200), data.ingeplandeBerichten()]);
  const later = new Map(ingepland.map((i) => [i.bericht.id, i.vanaf]));
  const stemevents = verzonden.filter((b) => b.opties?.length);

  return (
    <>
      <PaginaKop titel="Stemmen" terug={{ href: "/events", label: "Alle events" }}
        uitleg="Laat leden kiezen wat het volgende event wordt. De bot zet zelf één reactie per optie onder het stembericht; leden hoeven alleen te klikken. Wint een boss of skill, dan plan je hem met één klik.">
        <SnelLink href="/events/nieuw?soort=STEM" className="knop-primair">Nieuwe stemming</SnelLink>
      </PaginaKop>

      {stemevents.length > 0 && (
        <Kaart titel="Laatste stemevents" className="mb-6">
          <Tabel koppen={["Wanneer", "Stembericht", "Status", "Stemmen", ""]}>
            {stemevents.map((b) => (
              <tr key={b.id}>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(b.created_at, "kort")}</td>
                <td className="font-medium"><div>{b.titel}{b.door && <div className="text-xs font-normal text-tekst-3">door {b.door}</div>}</div></td>
                <td>{b.afgesloten_op ? <Badge>afgesloten</Badge> : b.message_id ? <Badge soort="goed">geplaatst</Badge>
                  : later.has(b.id) ? <Badge>ingepland {toonTijd(later.get(b.id), "kort")}</Badge> : <Badge soort="waarschuwing">wacht op bot</Badge>}
                  {!later.has(b.id) && opnieuwKan(b) && (
                    <ActieFormulier actie={verstuurOpnieuw} className="mt-2">
                      <input type="hidden" name="id" value={b.id} />
                      <Knop variant="secundair" klein bevestig={{
                        vraag: `${b.titel} opnieuw versturen?`,
                        uitleg: "Kijk eerst in Discord of het bericht er niet al staat. Anders staat het er straks dubbel.",
                        ja: "Opnieuw versturen", nee: "Annuleren",
                      }}>Opnieuw versturen</Knop>
                    </ActieFormulier>
                  )}
                </td>
                <td><Stemmen bericht={b} /><Winnaar bericht={b} /></td>
                <td className="text-right">
                  <div className="flex flex-wrap items-start justify-end gap-2">
                    <StemKnoppen bericht={b} />
                    <RegelActie soort="stem-verwijder" id={b.id} titel={b.titel} />
                  </div>
                </td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      )}
      {!stemevents.length && <p className="text-sm text-tekst-3">Nog geen stemmingen.</p>}
    </>
  );
}
