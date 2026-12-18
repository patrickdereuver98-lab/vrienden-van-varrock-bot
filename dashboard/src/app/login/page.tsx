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
      {melding && <p role="status" className="mb-4 rounded-lg border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">{melding}</p>}
      <form action={inloggenMetDiscord}>
        <button className="flex w-full items-center justify-center gap-2 rounded-lg min-h-11 bg-[#4752c4] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#3c45a5] sm:min-h-10">
          Inloggen met Discord
        </button>
      </form>
      <div className="my-5 flex items-center gap-3 text-hulp text-tekst-3">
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
      <div className="mt-6 border-t border-paneel-rand pt-5 text-center">
        <p className="mb-3 text-sm text-tekst-2">Nog geen account?</p>
        <Link href="/aanmelden"
          className="flex min-h-11 w-full items-center justify-center rounded-lg border border-goud/60 px-4 sm:min-h-10 py-2 text-sm font-medium text-goud-licht transition hover:border-goud hover:bg-goud/10">
          Account aanmaken
        </Link>
        <p className="mt-2 text-hulp text-tekst-3">Een admin keurt je aanvraag goed voordat je erin kunt.</p>
      </div>
    </AuthKader>
  );
}
