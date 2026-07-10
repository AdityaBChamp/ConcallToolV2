"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Dashboard" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/upcoming", label: "Upcoming" },
  { href: "/reports", label: "Reports" },
];

export function NavTabs() {
  const path = usePathname();
  return (
    <nav className="flex flex-wrap items-center gap-0.5 rounded-lg border p-0.5" style={{ background: "var(--surface-2)", borderColor: "var(--border)" }}>
      {TABS.map((t) => {
        const active = t.href === "/" ? path === "/" : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className="rounded-md px-3 py-1.5 text-xs font-semibold transition"
            style={
              active
                ? { background: "var(--surface)", color: "var(--ink)", boxShadow: "0 1px 2px rgba(11,11,11,0.06)" }
                : { color: "var(--muted)" }
            }
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
