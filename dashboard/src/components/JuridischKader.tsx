import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { BIJGEWERKT_OP, CONTACT_EMAIL } from "@/lib/juridisch";

/** Openbare tekstpagina (privacybeleid, voorwaarden) in de stijl van de inlogpagina. */
export function JuridischKader({ titel, children }: { titel: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen justify-center p-4 sm:py-10">
      <article className="w-full max-w-3xl overflow-hidden rounded-xl border border-goud/30 bg-paneel">
        <header className="border-b border-goud/30 bg-gradient-to-b from-schild to-schild-donker px-6 pb-6 pt-7 text-center">
          <Image src="/logo.png" alt="" width={138} height={160} priority className="mx-auto h-16 w-auto drop-shadow-lg" />
          <p className="mt-3 text-sm text-tekst-2">Discord-bot van Vrienden van Varrock</p>
          <h1 className="mt-1 text-2xl font-semibold text-white">{titel}</h1>
          <p className="mt-1 text-hulp text-tekst-3">Laatst bijgewerkt op {BIJGEWERKT_OP}</p>
        </header>
        <div className="space-y-6 px-6 py-8 text-sm leading-relaxed text-tekst-2 sm:px-10">{children}</div>
        <footer className="flex flex-wrap justify-center gap-x-6 gap-y-2 border-t border-paneel-rand px-6 py-4 text-sm">
          <Link href="/privacy" className="text-goud-licht hover:underline">Privacybeleid</Link>
          <Link href="/voorwaarden" className="text-goud-licht hover:underline">Gebruiksvoorwaarden</Link>
        </footer>
      </article>
    </main>
  );
}

/** Kopje met tekst eronder. */
export function Blok({ titel, children }: { titel: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-tekst">{titel}</h2>
      {children}
    </section>
  );
}

/** Hoe je contact opneemt; het e-mailadres staat er alleen als het is ingevuld. */
export function Contact() {
  return (
    <p>
      Stuur een bericht aan een staflid (Captain of hoger) in de Discord-server van Vrienden van Varrock.
      {CONTACT_EMAIL && (
        <> Mailen kan ook: <a href={`mailto:${CONTACT_EMAIL}`} className="text-goud-licht hover:underline">{CONTACT_EMAIL}</a>.</>
      )}
    </p>
  );
}
