import Image from "next/image";
import type { ReactNode } from "react";

import logo from "@/components/logo.webp";

/** Gecentreerd kader voor de inlog- en aanmeldpagina. */
export function AuthKader({ uitleg, children }: { uitleg: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm overflow-hidden rounded-2xl bg-paneel shadow-vlak">
        <div className="bg-schild px-6 pb-6 pt-7 text-center">
          <Image src={logo} alt="" priority unoptimized className="mx-auto h-20 w-auto drop-shadow-lg" />
          <h1 className="mt-3 breed text-xl text-white">Vrienden van Varrock</h1>
          <p className="mt-1 text-sm text-kop-tekst">{uitleg}</p>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </main>
  );
}
