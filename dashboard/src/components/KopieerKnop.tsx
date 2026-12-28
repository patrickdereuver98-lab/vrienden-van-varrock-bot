"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

/** Zet `waarde` op het klembord en laat dat even zien. */
export function KopieerKnop({ waarde, label }: { waarde: string; label: string }) {
  const [stand, setStand] = useState<"" | "ok" | "fout">("");
  useEffect(() => {
    if (!stand) return;
    const t = setTimeout(() => setStand(""), 2000);
    return () => clearTimeout(t);
  }, [stand]);
  const kopieer = () => {
    // Zonder https of toestemming bestaat het klembord niet.
    if (!navigator.clipboard) return setStand("fout");
    navigator.clipboard.writeText(waarde).then(() => setStand("ok"), () => setStand("fout"));
  };
  const Icoon = stand === "ok" ? Check : Copy;
  return (
    <button type="button" className="knop-secundair knop-klein" onClick={kopieer}>
      <Icoon aria-hidden className="size-4" />
      <span aria-live="polite">{stand === "ok" ? "Gekopieerd" : stand === "fout" ? "Kopiëren lukt niet" : label}</span>
    </button>
  );
}
