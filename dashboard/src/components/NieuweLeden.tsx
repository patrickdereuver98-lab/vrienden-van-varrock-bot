import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { SnelLink } from "@/components/SnelLink";
import { Badge, Kaart, Tabel } from "@/components/ui";
import { zetMaatje } from "@/lib/acties-maatje";
import type { Lid } from "@/lib/data";
import { metSoort } from "@/lib/domein/events";
import { NIEUW_DAGEN, type NieuwRij } from "@/lib/domein/nieuw";

const LIJST_ID = "maatjes-lijst";

/** Tabblad Nieuw: hoe gaat het met wie er net bij is? */
export function NieuweLeden({ rijen, maatjes, kaartHref }: {
  rijen: NieuwRij<Lid>[]; maatjes: string[]; kaartHref: (id: string) => string;
}) {
  return (
    <Kaart titel={`Nieuw (${rijen.length})`}
      uitleg={`Wie er in de laatste ${NIEUW_DAGEN} dagen bij kwam. Geef ze een maatje: een lid dat ze wegwijs maakt en meevraagt. Alleen staff ziet dit, er gaat niets naar Discord.`}>
      <datalist id={LIJST_ID}>{maatjes.map((n) => <option key={n} value={n} />)}</datalist>
      <Tabel koppen={["RSN", "Dagen", "Discord", "Meegedaan", "Maatje"]} leeg={!rijen.length}
        leegTekst={`Er kwam de laatste ${NIEUW_DAGEN} dagen niemand bij.`}>
        {rijen.map(({ lid, dagen, meegedaan, maatje }) => (
          <tr key={lid.id}>
            <td><SnelLink href={kaartHref(lid.id)} scroll={false} className="font-medium text-merk hover:underline">{lid.rsn ?? "Onbekend"}</SnelLink></td>
            <td className="tabular-nums">{dagen}</td>
            <td>{lid.discord_id ? <Badge soort="goed">gekoppeld</Badge> : <span className="text-tekst-3">niet gekoppeld</span>}</td>
            <td title={meegedaan.map((m) => metSoort(m.soort, m.titel)).join(", ") || undefined}>
              {meegedaan.length ? `${metSoort(meegedaan[0].soort, meegedaan[0].titel)}${meegedaan.length > 1 ? ` en nog ${meegedaan.length - 1}` : ""}`
                : <span className="text-tekst-3">nog niet</span>}
            </td>
            <td>
              <ActieFormulier actie={zetMaatje} className="w-full max-w-xs text-left">
                <input type="hidden" name="id" value={lid.id} />
                <div className="flex items-center gap-2">
                  <input key={maatje?.rsn ?? ""} name="maatje" list={LIJST_ID} defaultValue={maatje?.rsn ?? ""} placeholder="RSN" autoComplete="off"
                    maxLength={12} aria-label={`Maatje van ${lid.rsn}`} className="veld min-w-0 flex-1" />
                  <Knop variant="secundair">Opslaan</Knop>
                </div>
                {maatje?.status === "verlaten" && <p className="mt-1 text-hulp text-let-op">{maatje.rsn} zit niet meer in de clan. Kies iemand anders.</p>}
              </ActieFormulier>
            </td>
          </tr>
        ))}
      </Tabel>
    </Kaart>
  );
}
