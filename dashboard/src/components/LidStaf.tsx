import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { stuurLidDm, werkNotitie } from "@/lib/acties-leden";

/** Wat staff bij een lid bijhoudt en doet: een notitie en een DM via de bot. */
export function LidStaf({ id, rsn, notitie, kanDm }: { id: string; rsn: string; notitie: string | null; kanDm: boolean }) {
  return (
    <section className="space-y-4 border-t border-paneel-rand pt-4">
      <ActieFormulier actie={werkNotitie} className="space-y-2" bewaak>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="rsn" value={rsn} />
        <label className="label" htmlFor="kaart-notitie">Notitie van staff</label>
        <textarea id="kaart-notitie" name="notes" rows={3} maxLength={2000} defaultValue={notitie ?? ""} className="veld text-sm"
          placeholder="Alleen zichtbaar in het dashboard" />
        <Knop variant="secundair">Notitie opslaan</Knop>
      </ActieFormulier>
      {kanDm && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-merk">DM sturen via de bot</summary>
          <p className="mb-2 text-hulp text-tekst-3">Andere staff kan deze DM 90 dagen teruglezen in het verzendlog.</p>
          <ActieFormulier actie={stuurLidDm} className="space-y-2">
            <input type="hidden" name="id" value={id} />
            <textarea name="dm" aria-label="Bericht aan dit lid" rows={5} maxLength={1800} required className="veld text-sm"
              defaultValue={"Hoi {naam}, we hebben je een tijdje niet gezien in de clan. Alles goed? Je bent altijd welkom om weer mee te doen."} />
            <p className="text-hulp text-tekst-3">{"{naam}"} wordt de naam van het lid.</p>
            <Knop variant="secundair" bevestig={{ vraag: `DM sturen naar ${rsn}?`, uitleg: "De bot stuurt hem binnen 30 seconden.", ja: "Versturen", nee: "Nog niet" }}>DM versturen</Knop>
          </ActieFormulier>
        </details>
      )}
    </section>
  );
}
