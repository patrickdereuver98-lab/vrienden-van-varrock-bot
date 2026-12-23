
import { SoortIcoon } from "@/components/SoortIcoon";
import { Kaart } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import { EVENT_KEUZES } from "@/lib/domein/eventkeuzes";

/** Bovenaan Events: kies wat voor event je maakt. */
export function NieuwEventStart() {
  return (
    <Kaart titel="Nieuw event">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {EVENT_KEUZES.map((k) => (
          <SnelLink key={k.soort} href={`/events/nieuw?soort=${k.soort}`} className="knop-secundair !justify-start !py-3 max-sm:!gap-2 max-sm:!px-2.5">
            <SoortIcoon soort={k.soort} />{k.naam}
          </SnelLink>
        ))}
      </div>
    </Kaart>
  );
}
