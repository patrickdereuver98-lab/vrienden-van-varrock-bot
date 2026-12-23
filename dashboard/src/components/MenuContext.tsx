"use client";

import { usePathname } from "next/navigation";
import { createContext, Suspense, use, useContext, useMemo, type ReactNode } from "react";

import { Teller } from "@/components/Teller";
import { actieveSectie, menuVoor, type Sectie, type Teller as TellerSoort } from "@/lib/domein/menu";

type Tellers = Partial<Record<TellerSoort, number>>;
type Menu = { secties: Sectie[]; tellers: Promise<Tellers>; eigenaar: boolean };

const GEEN: Promise<Tellers> = Promise.resolve({});

const Context = createContext<Menu>({ secties: menuVoor({ admin: false, eigenaar: false }), tellers: GEEN, eigenaar: false });

/** Rechten en tellers één keer laden (layout); de balk en de paginakop lezen ze hier. De tellers komen later binnen. */
export function MenuProvider({ admin, eigenaar, tellers, children }: {
  admin: boolean; eigenaar: boolean; tellers: Promise<Tellers>; children: ReactNode;
}) {
  const waarde = useMemo(() => ({ secties: menuVoor({ admin, eigenaar }), tellers, eigenaar }), [admin, eigenaar, tellers]);
  return <Context.Provider value={waarde}>{children}</Context.Provider>;
}

export function useMenu(): Menu & { pad: string; huidig: Sectie } {
  const menu = useContext(Context);
  const pad = usePathname();
  return { ...menu, pad, huidig: actieveSectie(menu.secties, pad) };
}

function Aantal({ tel, klein }: { tel: (t: Tellers) => number; klein?: boolean }) {
  return <Teller aantal={tel(use(useContext(Context).tellers))} klein={klein} />;
}

/** Bolletje in het menu; houdt niets op zolang de aantallen nog onderweg zijn. */
export function MenuTeller(props: { tel: (t: Tellers) => number; klein?: boolean }) {
  return <Suspense fallback={null}><Aantal {...props} /></Suspense>;
}
