import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { AuthKader } from "@/components/AuthKader";
import { aanmelden } from "@/lib/acties-accounts";
import { huidigeBeheerder } from "@/lib/auth";
import { MIN_WACHTWOORD } from "@/lib/domein/accounts";

export const metadata: Metadata = { title: "Toegang aanvragen" };

export default async function AanmeldPagina() {
  if (await huidigeBeheerder()) redirect("/");
  return (
    <AuthKader uitleg="Maak een account aan. Een admin keurt je aanvraag goed voordat je erin kunt.">
      <ActieFormulier actie={aanmelden} className="space-y-4">
        <div>
          <label className="label" htmlFor="naam">Gebruikersnaam</label>
          <input
            id="naam" name="naam" autoComplete="username" autoCapitalize="none" required minLength={3} maxLength={24}
            pattern="[A-Za-z0-9_.\-]{3,24}" title="3 tot 24 tekens: letters, cijfers, punt, streepje of underscore" className="veld"
          />
          <p className="mt-1 text-xs text-slate-500">Bijvoorbeeld je RSN of Discord-naam, zonder spaties.</p>
        </div>
        <div>
          <label className="label" htmlFor="wachtwoord">Wachtwoord</label>
          <input id="wachtwoord" name="wachtwoord" type="password" autoComplete="new-password" required minLength={MIN_WACHTWOORD} maxLength={72} className="veld" />
          <p className="mt-1 text-xs text-slate-500">Minstens {MIN_WACHTWOORD} tekens.</p>
        </div>
        <div>
          <label className="label" htmlFor="herhaling">Wachtwoord herhalen</label>
          <input id="herhaling" name="herhaling" type="password" autoComplete="new-password" required className="veld" />
        </div>
        <Knop>Toegang aanvragen</Knop>
      </ActieFormulier>
      <p className="mt-6 text-center text-sm text-slate-400">
        Al een account? <Link href="/login" className="text-goud-licht hover:underline">Inloggen</Link>
      </p>
    </AuthKader>
  );
}
