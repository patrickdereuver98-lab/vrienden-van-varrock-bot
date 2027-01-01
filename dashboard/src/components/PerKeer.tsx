"use client";

import { useState, type ReactNode } from "react";

/** Een lange lijst in stukken: de eerste `per`, en daarna steeds zoveel erbij. */
export function PerKeer({ rijen, per, className }: { rijen: ReactNode[]; per: number; className?: string }) {
  const [toon, setToon] = useState(per);
  return (
    <>
      <ul className={className}>{rijen.slice(0, toon)}</ul>
      {rijen.length > toon && (
        <p className="mt-3 text-center">
          <button type="button" onClick={() => setToon(toon + per)} className="knop-secundair">Meer tonen ({toon} van {rijen.length})</button>
        </p>
      )}
    </>
  );
}
