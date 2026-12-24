"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Een rij tabbladen die opzij kan schuiven: het actieve tabblad komt in beeld, en aan een kant
 * waar er meer staan vervaagt de rand.
 */
export function SchuifRij({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const rij = ref.current!;
    const actief = rij.querySelector("[aria-current]");
    if (actief) {
      const a = actief.getBoundingClientRect(), r = rij.getBoundingClientRect();
      if (a.left < r.left + 40 || a.right > r.right - 40) rij.scrollLeft += a.left + a.width / 2 - (r.left + r.width / 2);
    }
    const randen = () => {
      const links = rij.scrollLeft > 2, rechts = rij.scrollLeft + rij.clientWidth < rij.scrollWidth - 2;
      rij.style.maskImage = links || rechts
        ? `linear-gradient(to right, ${links ? "transparent, black 2.5rem" : "black"}, ${rechts ? "black calc(100% - 2.5rem), transparent" : "black"})`
        : "";
    };
    randen();
    rij.addEventListener("scroll", randen, { passive: true });
    const maat = new ResizeObserver(randen);
    maat.observe(rij);
    return () => { rij.removeEventListener("scroll", randen); maat.disconnect(); };
  });
  return <div ref={ref} className={className}>{children}</div>;
}
