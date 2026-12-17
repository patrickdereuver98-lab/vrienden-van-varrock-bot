import { Navigatie } from "@/components/Navigatie";
import { uitloggen } from "@/lib/acties";
import { vereisBeheerder } from "@/lib/auth";

export default async function BeheerLayout({ children }: { children: React.ReactNode }) {
  const email = await vereisBeheerder();
  return (
    <div className="lg:flex">
      <aside className="border-b border-paneel-rand bg-paneel lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="flex h-full flex-col gap-4 p-4">
          <div className="flex items-center gap-2 px-2">
            <span className="text-2xl" aria-hidden>🛡️</span>
            <div>
              <div className="font-semibold text-white">Vrienden van Varrock</div>
              <div className="text-xs text-slate-400">Bot-beheer</div>
            </div>
          </div>
          <Navigatie />
          <div className="flex items-center justify-between gap-2 border-t border-paneel-rand pt-3 text-xs text-slate-400 lg:mt-auto lg:block lg:pt-4">
            <div className="truncate" title={email}>{email}</div>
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
