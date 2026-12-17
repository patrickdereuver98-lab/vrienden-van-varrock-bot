import Image from "next/image";
import type { ReactNode } from "react";

/** Gecentreerd kader voor de inlog- en aanmeldpagina. */
export function AuthKader({ uitleg, children }: { uitleg: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-lg border border-paneel-rand bg-paneel p-6">
        <div className="mb-6 text-center">
          <Image src="/logo.png" alt="" width={138} height={160} priority className="mx-auto h-20 w-auto" />
          <h1 className="mt-2 text-xl font-semibold text-white">VvV-bot beheer</h1>
          <p className="mt-1 text-sm text-slate-400">{uitleg}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
