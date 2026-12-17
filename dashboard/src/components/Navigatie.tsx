"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/", label: "Overzicht", icoon: "📊" },
  { href: "/leden", label: "Leden", icoon: "👥" },
  { href: "/events", label: "Events", icoon: "📅" },
  { href: "/winnaars", label: "Winnaars", icoon: "🏆" },
  { href: "/teksten", label: "Teksten", icoon: "✏️" },
  { href: "/instellingen", label: "Bot-instellingen", icoon: "⚙️" },
  { href: "/verbindingen", label: "Verbindingen & taken", icoon: "🔌" },
  { href: "/logboek", label: "Logboek", icoon: "📜" },
];

export function Navigatie() {
  const pad = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto lg:flex-col">
      {ITEMS.map((item) => {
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
          </Link>
        );
      })}
    </nav>
  );
}
