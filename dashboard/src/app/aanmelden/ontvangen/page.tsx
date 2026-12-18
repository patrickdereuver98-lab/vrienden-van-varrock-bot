import type { Metadata } from "next";
import Link from "next/link";

import { AuthKader } from "@/components/AuthKader";
import { controleerGebruikersnaam } from "@/lib/domein/accounts";

export const metadata: Metadata = { title: "Aanvraag ontvangen" };

export default async function AanvraagOntvangen({ searchParams }: { searchParams: Promise<{ naam?: string }> }) {
  const naam = (await searchParams).naam ?? "";
  const geldig = controleerGebruikersnaam(naam) === null; // alleen tonen wat een echte gebruikersnaam kan zijn
  return (
    <AuthKader uitleg="Bedankt voor je aanvraag!">
      <div className="space-y-4 text-center">
        <div className="text-4xl" aria-hidden>✅</div>
        <p className="text-sm text-slate-200">
          {geldig ? <>Je account <strong className="text-white">{naam}</strong> is aangemaakt</> : "Je account is aangemaakt"}{" "}
          en wacht op goedkeuring van een admin.
        </p>
        <p className="text-sm text-slate-400">
          Zodra je bent goedgekeurd, log je in met je gebruikersnaam en wachtwoord.
        </p>
        <Link href="/login" className="inline-block rounded-md bg-goud px-4 py-2 text-sm font-medium text-black hover:bg-goud-licht">
          Naar inloggen
        </Link>
      </div>
    </AuthKader>
  );
}
