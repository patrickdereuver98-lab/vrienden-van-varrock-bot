import Image from "next/image";
import type { ReactNode } from "react";

/** Gecentreerd kader voor de inlog- en aanmeldpagina. */
export function AuthKader({ uitleg, children }: { uitleg: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm overflow-hidden rounded-xl border border-goud/30 bg-paneel">
        <div className="border-b border-goud/30 bg-gradient-to-b from-schild to-schild-donker px-6 pb-6 pt-7 text-center">
          <Image src="/logo.png" alt="" width={138} height={160} priority className="mx-auto h-20 w-auto drop-shadow-lg" />
          <h1 className="mt-3 text-xl font-semibold text-white">Vrienden van Varrock</h1>
          <p className="mt-1 text-sm text-tekst">{uitleg}</p>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </main>
  );
}
