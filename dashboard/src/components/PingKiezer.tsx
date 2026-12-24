import { Keuzelijst } from "@/components/Keuzelijst";

/** Welke rol bij de aankondiging gepingd wordt. Standaard niemand. */
export function PingKiezer({ rollen, label = "Ping bij de aankondiging" }: {
  rollen: { id: string; naam: string }[]; label?: string;
}) {
  if (!rollen.length) return null;
  return (
    <div className="max-w-sm">
      <label className="label" htmlFor="ping_rol">{label}</label>
      <Keuzelijst id="ping_rol" name="ping_rol" defaultValue="" className="veld">
        <option value="">Niemand</option>
        {rollen.map((r) => <option key={r.id} value={r.id}>@{r.naam}</option>)}
      </Keuzelijst>
      <p className="mt-1 text-hulp text-tekst-3">Krijgt niemand een melding? Laat in Discord iedereen deze rol vermelden, of geef de bot het recht om alle rollen te vermelden.</p>
    </div>
  );
}
