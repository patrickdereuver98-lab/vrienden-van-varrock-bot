"use client";

import Link, { useLinkStatus } from "next/link";
import { useState, type ComponentProps } from "react";

/** Dun balkje bovenaan het scherm zolang de volgende pagina nog onderweg is (pas na een tel, zie globals.css). */
function Onderweg() {
  const { pending } = useLinkStatus();
  return pending ? <span aria-hidden className="onderweg" /> : null;
}

/**
 * Link die de hele pagina alvast ophaalt zodra je hem aanwijst (muis, vinger of Tab), zodat hij er na de klik
 * meestal al staat. Tot die tijd vraagt hij niets op: een lijst met vijftig links zou anders vijftig keer de
 * server aanroepen.
 *
 * Er is bewust geen loading.tsx: React houdt een laadscherm minstens 300 ms vast, ook als de pagina er na 80 ms
 * al is. Nu blijft de vorige pagina staan tot de nieuwe er is, met een balkje erboven als dat even duurt.
 */
export function SnelLink({ prefetch, onPointerEnter, onPointerLeave, onFocus, onBlur, children, ...rest }:
  ComponentProps<typeof Link>) {
  const [aangewezen, setAangewezen] = useState(false);
  return (
    <Link {...rest} prefetch={prefetch ?? (aangewezen)}
      onPointerEnter={(e) => { setAangewezen(true); onPointerEnter?.(e); }}
      onPointerLeave={(e) => { setAangewezen(false); onPointerLeave?.(e); }}
      onFocus={(e) => { setAangewezen(true); onFocus?.(e); }}
      onBlur={(e) => { setAangewezen(false); onBlur?.(e); }}>
      {children}<Onderweg />
    </Link>
  );
}
