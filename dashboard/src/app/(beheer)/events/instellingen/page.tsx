import type { Metadata } from "next";
import Link from "next/link";

import { ActieFormulier } from "@/components/ActieFormulier";
import { DiscordKiezer, type DiscordOptie } from "@/components/DiscordKiezer";
import { GetalRij, Groep, Onderwerpen, Rij } from "@/components/Onderwerpen";
import { kiesTab, PaginaKop, Schakelaar, type Tab } from "@/components/ui";
import { VernieuwLijsten } from "@/components/VernieuwLijsten";
import { slaInstellingenOp } from "@/lib/acties";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { prijzenUit } from "@/lib/domein/events";
import { EVENT_GETALLEN, FEATURES, FEATURES_EVENTS, KANALEN, KANALEN_EVENTS } from "@/lib/domein/instellingen";

export const metadata: Metadata = { title: "Eventinstellingen" };

const TABS: Tab[] = [
  { sleutel: "algemeen", label: "Algemeen" },
  { sleutel: "kanalen", label: "Kanalen" },
];

export default async function EventInstellingen({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await vereisBeheerder();
  const tab = kiesTab(TABS, (await searchParams).tab);
  const [inst, kanalen] = await Promise.all([data.instellingen(), data.serverKanalen()]);
  const kanaalOpties: DiscordOptie[] = kanalen.map((k) => ({ id: k.id, naam: k.naam, groep: k.categorie || undefined }));

  return (
    <>
      <PaginaKop titel="Eventinstellingen" uitleg="Alles wat geldt voor events en de bingo." />
      <Onderwerpen items={TABS} actief={tab} basis="/events/instellingen">
        {tab === "algemeen" && (
          <ActieFormulier key={tab} actie={slaInstellingenOp} balk>
            <input type="hidden" name="onderdeel" value="events" />
            <Groep titel="Aan of uit">
              {FEATURES_EVENTS.map((k) => (
                <div key={k} className="py-1"><Schakelaar naam={`feature_${k}`} label={FEATURES[k]} aan={inst[`feature_${k}`] !== false} /></div>
              ))}
            </Groep>
            <Groep titel="Bij elk event">
              {EVENT_GETALLEN.map((g) => <GetalRij key={g.sleutel} instelling={g} waarde={inst[g.sleutel]} />)}
              <Rij label="Standaardprijzen" voor="event_prijzen"
                uitleg="Per plek, gescheiden door komma's. Staan vooraf ingevuld bij een nieuw event. Leeg = geen prijzen.">
                <input id="event_prijzen" name="event_prijzen" maxLength={600} className="veld" aria-describedby="event_prijzen-uitleg"
                  defaultValue={prijzenUit(inst.event_prijzen ?? ["10M gp", "5M gp", "2M gp"]).join(", ")}
                  placeholder="bv. 10M gp, 5M gp, 2M gp" />
              </Rij>
            </Groep>
          </ActieFormulier>
        )}

        {tab === "kanalen" && (
          <>
            <VernieuwLijsten gevuld={!!kanalen.length} />
            <ActieFormulier key={tab} actie={slaInstellingenOp} balk>
              <input type="hidden" name="onderdeel" value="eventkanalen" />
              <Groep titel="Waar plaatst de bot wat?"
                uitleg={<>De overige kanalen staan bij <Link href="/instellingen?tab=kanalen" className="underline">Bot &gt; Instellingen</Link>, net als de <Link href="/instellingen?tab=server" className="underline">staff-rol</Link>.</>}>
                {KANALEN_EVENTS.map((k) => (
                  <Rij key={k} label={KANALEN[k]} voor={`channel_${k}`}>
                    <DiscordKiezer id={`channel_${k}`} naam={`channel_${k}`} soort="kanaal" opties={kanaalOpties}
                      waarde={inst[`channel_${k}`] == null ? "" : String(inst[`channel_${k}`])} />
                  </Rij>
                ))}
              </Groep>
            </ActieFormulier>
          </>
        )}
      </Onderwerpen>
    </>
  );
}
