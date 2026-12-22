"use client";

import { useEffect } from "react";

/** G keurt goed, A keurt af, L gaat naar de volgende. Niet tijdens typen of met een venster open. */
export function Toetsen() {
  useEffect(() => {
    const bijToets = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const doel = e.target as HTMLElement;
      if (doel.closest("input, select, textarea, [contenteditable]") || document.querySelector("dialog[open]")) return;
      const toets = e.key.toLowerCase();
      if (!["g", "a", "l"].includes(toets)) return;
      const knop = document.querySelector<HTMLElement>(`[data-toets="${toets}"]`)?.querySelector<HTMLElement>("button, a");
      if (!knop) return;
      e.preventDefault();
      knop.click();
    };
    document.addEventListener("keydown", bijToets);
    return () => document.removeEventListener("keydown", bijToets);
  }, []);
  return null;
}
