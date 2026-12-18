import { LogOut } from "lucide-react";
import Image from "next/image";

import { Navigatie } from "@/components/Navigatie";
import { uitloggen } from "@/lib/acties-accounts";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import { aantalTeBeoordelen, aantalWachtendeAanvragen } from "@/lib/data";

export default async function BeheerLayout({ children }: { children: React.ReactNode }) {
  const naam = await vereisBeheerder();
  const toegang = await huidigeToegang();
  const admin = toegang.soort === "toegang" && toegang.rol === "admin";
  // Tellers in het menu: hetzelfde werk dat ook onder "Nu nodig" op het overzicht staat.
  const [wachtend, bingo] = await Promise.all([
    admin ? aantalWachtendeAanvragen() : Promise.resolve(0),
    aantalTeBeoordelen().catch(() => 0),
  ]);
  const tellers: Record<string, number> = { "/gebruikers": wachtend, "/bingo": bingo };

  const kop = (
    <div className="flex items-center gap-3">
      <Image src="/logo.png" alt="" width={138} height={160} className="h-9 w-auto" priority />
      <div className="leading-tight">
        <div className="font-semibold text-white">Vrienden van Varrock</div>
        <div className="text-xs text-goud-licht/80">Bot-beheer</div>
      </div>
    </div>
  );
  const voet = (
    <div className="flex items-center justify-between gap-2 text-sm">
      <div className="min-w-0">
        <div className="text-hulp text-tekst-3">Ingelogd als</div>
        <div className="truncate text-tekst" title={naam}>{naam}</div>
      </div>
      <form action={uitloggen}>
        <button className="rounded-lg p-2 text-tekst-3 transition hover:bg-white/5 hover:text-white" title="Uitloggen">
          <LogOut aria-hidden className="size-4" />
          <span className="sr-only">Uitloggen</span>
        </button>
      </form>
    </div>
  );

  return (
    <div className="lg:flex">
      <a href="#inhoud" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-goud focus:px-3 focus:py-2 focus:text-black">
        Naar de inhoud
      </a>
      <Navigatie admin={admin} tellers={tellers} kop={kop} voet={voet} />
      <main id="inhoud" className="mx-auto w-full max-w-7xl px-4 pb-24 pt-6 sm:px-6 lg:px-10 lg:py-10">{children}</main>
    </div>
  );
}
