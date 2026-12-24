import { Keuzelijst } from "@/components/Keuzelijst";

// Kanaal of rol kiezen op naam. De lijsten komen van de bot (bot_settings server_kanalen en
// server_rollen). Is er nog geen lijst, dan valt hij terug op een gewoon ID-veld.

export type DiscordOptie = { id: string; naam: string; groep?: string };

type Props = {
  id: string;
  naam: string;
  soort: "kanaal" | "rol";
  waarde?: string | null;
  opties: DiscordOptie[];
  /** Tekst voor "geen keuze". */
  leeg?: string;
  className?: string;
  ariaLabel?: string;
};

function groepeer(opties: DiscordOptie[]): [string, DiscordOptie[]][] {
  const groepen = new Map<string, DiscordOptie[]>();
  for (const o of opties) {
    const g = o.groep ?? "";
    groepen.set(g, [...(groepen.get(g) ?? []), o]);
  }
  return [...groepen.entries()];
}

export function DiscordKiezer({ id, naam, soort, waarde, opties, leeg = "Niet ingesteld", className = "veld", ariaLabel }: Props) {
  const huidig = waarde ?? "";
  if (!opties.length) {
    return (
      <input id={id} name={naam} defaultValue={huidig} inputMode="numeric" aria-label={ariaLabel}
        placeholder={soort === "kanaal" ? "Kanaal-ID" : "Rol-ID"} className={`${className} font-mono`} />
    );
  }
  const teken = soort === "kanaal" ? "#" : "@";
  const onbekend = huidig && !opties.some((o) => o.id === huidig);
  const groepen = groepeer(opties);
  const optie = (o: DiscordOptie) => <option key={o.id} value={o.id}>{teken}{o.naam}</option>;
  return (
    <Keuzelijst id={id} name={naam} defaultValue={huidig} aria-label={ariaLabel} className={className}>
      <option value="">{leeg}</option>
      {onbekend && <option value={huidig}>Onbekend {soort} ({huidig})</option>}
      {groepen.length > 1 || groepen[0]?.[0]
        ? groepen.map(([g, lijst]) => <optgroup key={g || "-"} label={g || "Zonder categorie"}>{lijst.map(optie)}</optgroup>)
        : opties.map(optie)}
    </Keuzelijst>
  );
}
