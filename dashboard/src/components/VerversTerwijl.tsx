"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Ververst de pagina elke paar seconden zolang de bot nog bezig is (max. 6 minuten: na 5 telt een concept als hangend). */
export function VerversTerwijl({ bezig, elke = 4000 }: { bezig: boolean; elke?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!bezig) return;
    const start = Date.now();
    const id = window.setInterval(() => {
      if (Date.now() - start > 360_000) window.clearInterval(id);
      else router.refresh();
    }, elke);
    return () => window.clearInterval(id);
  }, [bezig, elke, router]);
  return null;
}
