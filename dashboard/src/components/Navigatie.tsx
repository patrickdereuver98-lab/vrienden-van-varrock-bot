"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/", label: "Overzicht", icoon: "📊" },
  { href: "/leden", label: "Leden", icoon: "👥" },
  { href: "/events", label: "Events", icoon: "📅" },
  { href: "/winnaars", label: "Winnaars", icoon: "🏆" },
  { href: "/berichten", label: "Berichten & polls", icoon: "📣" },
  { href: "/teksten", label: "Teksten", icoon: "✏️" },
  { href: "/instellingen", label: "Bot-instellingen", icoon: "⚙️" },
  { href: "/verbindingen", label: "Verbindingen & taken", icoon: "🔌" },
  { href: "/logboek", label: "Logboek", icoon: "📜" },
];

const GEBRUIKERS = { href: "/gebruikers", label: "Gebruikers", icoon: "🔑" };

export function Navigatie({ admin, wachtend }: { admin: boolean; wachtend: number }) {
  const pad = usePathname();
  const items = admin ? [...ITEMS, GEBRUIKERS] : ITEMS;
  return (
    <nav className="flex gap-1 overflow-x-auto lg:flex-col">
      {items.map((item) => {
        const actief = item.href === "/" ? pad === "/" : pad.startsWith(item.href);
        return (
          <Link
            key={item.href} href={item.href} aria-current={actief ? "page" : undefined}
            className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm transition ${
              actief ? "bg-goud/15 font-medium text-goud-licht" : "text-slate-300 hover:bg-white/5 hover:text-white"
            }`}
          >
            <span aria-hidden>{item.icoon}</span>
            {item.label}
            {item === GEBRUIKERS && wachtend > 0 && (
              <span className="ml-auto rounded-full bg-goud px-1.5 text-xs font-semibold text-black" title="Openstaande aanvragen">
                {wachtend}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
