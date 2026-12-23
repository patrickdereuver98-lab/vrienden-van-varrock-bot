/** Welke rol bij de aankondiging gepingd wordt. Standaard niemand. */
export function PingKiezer({ rollen, label = "Ping bij de aankondiging" }: {
  rollen: { id: string; naam: string }[]; label?: string;
}) {
  if (!rollen.length) return null;
  return (
    <div className="max-w-sm">
      <label className="label" htmlFor="ping_rol">{label}</label>
      <select id="ping_rol" name="ping_rol" defaultValue="" className="veld">
        <option value="">Niemand</option>
        {rollen.map((r) => <option key={r.id} value={r.id}>@{r.naam}</option>)}
      </select>
    </div>
  );
}
