// Wat er op de ledenkaart echt veranderd is. Het formulier stuurt van elk veld mee wat staff zag (`*_was`):
// alleen wat staff zelf wijzigde wordt geschreven, zodat een open kaart niets terugzet dat intussen
// door de bot of een collega is aangepast.

export type LidVelden = {
  current_rank: string | null; joined_clan_at: string | null; manual_override: boolean; niveau_override: string | null;
};

/** Elk veld als tekst, zoals het formulier het verstuurt: "" = leeg, vinkje = "on". */
export type LidFormulier = Record<keyof LidVelden, string>;

export function alsFormulier(v: LidVelden): LidFormulier {
  return {
    current_rank: v.current_rank ?? "", joined_clan_at: v.joined_clan_at?.slice(0, 10) ?? "",
    manual_override: v.manual_override ? "on" : "", niveau_override: v.niveau_override ?? "",
  };
}

/** `conflict` = staff wijzigde een veld dat intussen ook in de database veranderde. */
export function lidWijziging(was: LidFormulier, nieuw: Partial<LidFormulier>, huidig: LidVelden):
  { wijziging: Partial<LidVelden> } | { conflict: true } {
  const nu = alsFormulier(huidig);
  const wijziging: Partial<LidVelden> = {};
  for (const k of Object.keys(nu) as (keyof LidVelden)[]) {
    const v = nieuw[k];
    if (v === undefined || v === was[k] || v === nu[k]) continue;
    if (k === "current_rank" && !v) continue; // "Geen rank" slaat niets op
    if (was[k] !== nu[k]) return { conflict: true };
    Object.assign(wijziging, { [k]: k === "manual_override" ? v === "on" : v || null });
  }
  return { wijziging };
}
