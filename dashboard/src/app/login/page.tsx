import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthKader } from "@/components/AuthKader";
import { inloggenMetDiscord } from "@/lib/acties-accounts";
import { huidigeBeheerder } from "@/lib/auth";

export const metadata: Metadata = { title: "Inloggen" };

const MELDINGEN: Record<string, string> = {
  wachtend: "Je aanvraag staat klaar. Je kunt erin zodra een admin je heeft goedgekeurd.",
  geweigerd: "Je hebt geen toegang (meer) tot het dashboard.",
  geen: "Dit account heeft geen toegang tot het dashboard.",
  vol: "Er staan te veel aanvragen open. Vraag een admin in Discord en probeer het later opnieuw.",
  mislukt: "Inloggen met Discord is niet gelukt. Probeer het opnieuw.",
};

export default async function LoginPagina({ searchParams }: { searchParams: Promise<{ melding?: string }> }) {
  if (await huidigeBeheerder()) redirect("/");
  const soort = (await searchParams).melding ?? "";
  const melding = Object.hasOwn(MELDINGEN, soort) ? MELDINGEN[soort] : undefined;
  return (
    <AuthKader uitleg="Alleen voor goedgekeurde beheerders van Vrienden van Varrock.">
      {melding && <p role="status" className="mb-4 rounded-lg border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">{melding}</p>}
      <form action={inloggenMetDiscord}>
        <button className="flex w-full items-center justify-center gap-2 rounded-lg min-h-11 bg-[#4752c4] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#3c45a5] sm:min-h-10">
          Inloggen met Discord
        </button>
      </form>
      <p className="mt-4 text-center text-hulp text-tekst-3">Nieuw? Log in met Discord, dan staat je aanvraag klaar voor een admin.</p>
    </AuthKader>
  );
}
