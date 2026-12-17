import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { AuthKader } from "@/components/AuthKader";
import { inloggen, inloggenMetDiscord } from "@/lib/acties-accounts";
import { huidigeBeheerder } from "@/lib/auth";

export const metadata: Metadata = { title: "Inloggen" };

const MELDINGEN: Record<string, string> = {
  wachtend: "Je aanvraag staat klaar. Je kunt erin zodra een admin je heeft goedgekeurd.",
  geweigerd: "Je hebt geen toegang (meer) tot het dashboard.",
  geen: "Dit account heeft geen toegang tot het dashboard.",
  mislukt: "Inloggen met Discord is niet gelukt. Probeer het opnieuw.",
};

export default async function LoginPagina({ searchParams }: { searchParams: Promise<{ melding?: string }> }) {
  if (await huidigeBeheerder()) redirect("/");
  const melding = MELDINGEN[(await searchParams).melding ?? ""];
  return (
    <AuthKader uitleg="Alleen voor goedgekeurde beheerders van Vrienden van Varrock.">
      {melding && <p role="status" className="mb-4 rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-sm text-sky-200">{melding}</p>}
      <form action={inloggenMetDiscord}>
        <button className="flex w-full items-center justify-center gap-2 rounded-md bg-[#5865F2] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#4752c4]">
          Inloggen met Discord
        </button>
      </form>
      <div className="my-5 flex items-center gap-3 text-xs text-slate-500">
        <span className="h-px flex-1 bg-paneel-rand" />of met gebruikersnaam<span className="h-px flex-1 bg-paneel-rand" />
      </div>
      <ActieFormulier actie={inloggen} className="space-y-4">
        <div>
          <label className="label" htmlFor="naam">Gebruikersnaam of e-mail</label>
          <input id="naam" name="naam" autoComplete="username" autoCapitalize="none" required className="veld" />
        </div>
        <div>
          <label className="label" htmlFor="wachtwoord">Wachtwoord</label>
          <input id="wachtwoord" name="wachtwoord" type="password" autoComplete="current-password" required className="veld" />
        </div>
        <Knop>Inloggen</Knop>
      </ActieFormulier>
      <p className="mt-6 text-center text-sm text-slate-400">
        Geen Discord? <Link href="/aanmelden" className="text-goud-licht hover:underline">Maak een account aan</Link>
      </p>
    </AuthKader>
  );
}
