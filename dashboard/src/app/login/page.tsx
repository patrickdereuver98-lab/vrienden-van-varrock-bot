import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { inloggen } from "@/lib/acties";
import { huidigeBeheerder } from "@/lib/auth";

export const metadata: Metadata = { title: "Inloggen" };

export default async function LoginPagina() {
  if (await huidigeBeheerder()) redirect("/");
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-lg border border-paneel-rand bg-paneel p-6">
        <div className="mb-6 text-center">
          <div className="text-4xl" aria-hidden>🛡️</div>
          <h1 className="mt-2 text-xl font-semibold text-white">VvV-bot beheer</h1>
          <p className="mt-1 text-sm text-slate-400">Alleen voor beheerders van Vrienden van Varrock.</p>
        </div>
        <ActieFormulier actie={inloggen} className="space-y-4">
          <div>
            <label className="label" htmlFor="email">E-mailadres</label>
            <input id="email" name="email" type="email" autoComplete="username" required className="veld" />
          </div>
          <div>
            <label className="label" htmlFor="wachtwoord">Wachtwoord</label>
            <input id="wachtwoord" name="wachtwoord" type="password" autoComplete="current-password" required className="veld" />
          </div>
          <Knop>Inloggen</Knop>
        </ActieFormulier>
      </div>
    </main>
  );
}
