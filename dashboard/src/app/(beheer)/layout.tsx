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
        <div className="flex h-full flex-col gap-4 p-4">
          <div className="flex items-center gap-2 px-2">
            <Image src="/logo.png" alt="" width={138} height={160} className="h-9 w-auto" />
            <div>
              <div className="font-semibold text-white">Vrienden van Varrock</div>
              <div className="text-xs text-slate-400">Bot-beheer</div>
            </div>
          </div>
          <Navigatie admin={admin} wachtend={wachtend} />
          <div className="flex items-center justify-between gap-2 border-t border-paneel-rand pt-3 text-xs text-slate-400 lg:mt-auto lg:block lg:pt-4">
            <div className="truncate" title={naam}>{naam}</div>
            <form action={uitloggen}>
              <button className="text-slate-300 underline-offset-2 hover:text-white hover:underline lg:mt-2">Uitloggen</button>
            </form>
          </div>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
}
