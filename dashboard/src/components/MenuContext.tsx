"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useMemo, type ReactNode } from "react";

import { actieveSectie, menuVoor, type Sectie, type Teller } from "@/lib/domein/menu";

type Tellers = Partial<Record<Teller, number>>;
type Menu = { secties: Sectie[]; tellers: Tellers };

const Context = createContext<Menu>({ secties: menuVoor({ admin: false, eigenaar: false }), tellers: {} });

/** Rechten en tellers één keer laden (layout); de balk en de paginakop lezen ze hier. */
export function MenuProvider({ admin, eigenaar, tellers, children }: {
  admin: boolean; eigenaar: boolean; tellers: Tellers; children: ReactNode;
}) {
  const waarde = useMemo(() => ({ secties: menuVoor({ admin, eigenaar }), tellers }), [admin, eigenaar, tellers]);
  return <Context.Provider value={waarde}>{children}</Context.Provider>;
}

export function useMenu(): Menu & { pad: string; huidig: Sectie } {
  const menu = useContext(Context);
  const pad = usePathname();
  return { ...menu, pad, huidig: actieveSectie(menu.secties, pad) };
}
