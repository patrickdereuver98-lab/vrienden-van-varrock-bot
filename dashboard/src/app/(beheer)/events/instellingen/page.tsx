import type { Metadata } from "next";
import Link from "next/link";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { GetalVeld } from "@/components/GetalVeld";
import { Kaart, PaginaKop, Schakelaar } from "@/components/ui";
import { slaFunctiesOp } from "@/lib/acties";
import { slaEventInstellingenOp } from "@/lib/acties-events";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { prijzenUit } from "@/lib/domein/events";
import { FEATURES, FEATURES_EVENTS } from "@/lib/domein/instellingen";

export const metadata: Metadata = { title: "Eventinstellingen" };

export default async function EventInstellingen() {
  await vereisBeheerder();
  const inst = await data.instellingen();

  return (
    <>
      <PaginaKop titel="Eventinstellingen" uitleg="Alles wat geldt voor events en de bingo. Wijzigingen gelden direct." />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Kaart titel="Events"
          uitleg="Live top 10: de bot vraagt per lopend event alleen de gains van die ene skill of boss op bij Wise Old Man (één verzoek).">
          <ActieFormulier actie={slaEventInstellingenOp} className="space-y-4" bewaak>
            <GetalVeld naam="stand_interval_minuten" label="Live top 10 bijwerken elke … minuten" waarde={inst.stand_interval_minuten}
              standaard={60} min={15} max={1440} />
            <div>
              <label className="label" htmlFor="event_prijzen">Standaardprijzen</label>
              <input id="event_prijzen" name="event_prijzen" maxLength={600} className="veld" aria-describedby="prijzen-uitleg"
                defaultValue={prijzenUit(inst.event_prijzen ?? ["10M gp", "5M gp", "2M gp"]).join(", ")}
                placeholder="bv. 10M gp, 5M gp, 2M gp" />
              <p id="prijzen-uitleg" className="mt-1 text-hulp text-tekst-3">Per plek, gescheiden door komma&apos;s. Staan vooraf ingevuld bij een nieuw event. Leeg = geen prijzen.</p>
            </div>
            <Knop>Eventinstellingen opslaan</Knop>
          </ActieFormulier>
        </Kaart>

        <Kaart titel="Aan of uit" uitleg="Zet event-onderdelen van de bot aan of uit.">
          <ActieFormulier actie={slaFunctiesOp} bewaak>
            <input type="hidden" name="pad" value="/events/instellingen" />
            <div className="divide-y divide-paneel-rand/60">
              {FEATURES_EVENTS.map((k) => (
                <div key={k}>
                  <input type="hidden" name="functie" value={k} />
                  <Schakelaar naam={`feature_${k}`} label={FEATURES[k]} aan={inst[`feature_${k}`] !== false} />
                </div>
              ))}
            </div>
            <div className="mt-4"><Knop>Opslaan</Knop></div>
          </ActieFormulier>
          <p className="mt-5 border-t border-paneel-rand pt-4 text-hulp text-tekst-3">
            De kanalen #events en #bingo kies je bij <Link href="/instellingen?tab=kanalen" className="underline">Bot &gt; Instellingen &gt; Kanalen</Link>.
            Wie drop-screenshots mag goedkeuren, staat bij de <Link href="/instellingen" className="underline">staff-rol</Link>.
          </p>
        </Kaart>
      </div>
    </>
  );
}
