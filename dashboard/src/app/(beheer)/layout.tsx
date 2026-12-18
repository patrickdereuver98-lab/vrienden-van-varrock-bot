import Image from "next/image";
import { Navigatie } from "@/components/Navigatie";
import { uitloggen } from "@/lib/acties-accounts";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import { aantalWachtendeAanvragen } from "@/lib/data";

export default async function BeheerLayout({ children }: { children: React.ReactNode }) {
  const naam = await vereisBeheerder();
  const toegang = await huidigeToegang();
  const admin = toegang.soort === "toegang" && toegang.rol === "admin";
  const wachtend = admin ? await aantalWachtendeAanvragen() : 0;
  return (
    <div className="lg:flex">
      <aside className="border-b border-paneel-rand bg-paneel lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="flex h-full flex-col gap-3 p-3 lg:gap-4 lg:p-4">
          <div className="flex items-center gap-2 px-1 lg:px-2">
            <Image src="/logo.png" alt="" width={138} height={160} className="h-8 w-auto lg:h-9" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-white">Vrienden van Varrock</div>
              <div className="text-xs text-slate-400">Bot-beheer</div>
            </div>
            {/* Telefoon: gebruiker en uitloggen rechts in de kop, niet als losse balk. */}
            <form action={uitloggen} className="lg:hidden">
              <button className="rounded-md px-2 py-1 text-xs text-slate-300 hover:bg-white/5 hover:text-white" title={`Ingelogd als ${naam}`}>
                Uitloggen
              </button>
            </form>
          </div>
          <Navigatie admin={admin} wachtend={wachtend} />
          <div className="hidden border-t border-paneel-rand pt-4 text-xs text-slate-400 lg:mt-auto lg:block">
            <div className="truncate" title={naam}>{naam}</div>
            <form action={uitloggen}>
              <button className="mt-2 text-slate-300 underline-offset-2 hover:text-white hover:underline">Uitloggen</button>
            </form>
          </div>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
}
