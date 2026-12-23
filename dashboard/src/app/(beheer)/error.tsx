"use client";

import { RotateCw } from "lucide-react";
import { useEffect } from "react";

import { PaginaKop } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";

/** Foutscherm binnen het dashboard: het menu blijft staan, je kunt het opnieuw proberen. */
export default function Fout({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <>
    <PaginaKop titel="Kon niet laden" />
    <div role="alert" className="mx-auto max-w-lg rounded-2xl bg-paneel p-6 shadow-vlak">
      <h2 className="breed text-lg text-tekst">Deze pagina kon niet laden</h2>
      <p className="mt-2 text-sm text-tekst-2">
        Waarschijnlijk was de database even niet bereikbaar. Probeer het opnieuw. Blijft het misgaan, kijk dan bij Status of de verbindingen werken.
      </p>
      {error.digest && <p className="mt-2 font-mono text-hulp text-tekst-3">Foutcode: {error.digest}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={reset} className="knop-primair"><RotateCw aria-hidden className="size-4" /> Opnieuw proberen</button>
        <SnelLink href="/verbindingen" className="knop-secundair">Naar Status</SnelLink>
      </div>
    </div>
    </>
  );
}
