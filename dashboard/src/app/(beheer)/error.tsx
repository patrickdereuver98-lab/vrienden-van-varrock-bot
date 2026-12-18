"use client";

import { RotateCw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

/** Foutscherm binnen het dashboard: het menu blijft staan, je kunt het opnieuw proberen. */
export default function Fout({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className="mx-auto max-w-lg rounded-xl border border-fout/40 bg-fout/5 p-6">
      <h1 className="text-lg font-semibold text-white">Deze pagina kon niet laden</h1>
      <p className="mt-2 text-sm text-tekst-2">
        Waarschijnlijk was de database even niet bereikbaar. Probeer het opnieuw. Blijft het misgaan, kijk dan bij Status of de verbindingen werken.
      </p>
      {error.digest && <p className="mt-2 font-mono text-hulp text-tekst-3">Foutcode: {error.digest}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={reset} className="knop-primair"><RotateCw aria-hidden className="size-4" /> Opnieuw proberen</button>
        <Link href="/verbindingen" className="knop-secundair">Naar Status</Link>
      </div>
    </div>
  );
}
