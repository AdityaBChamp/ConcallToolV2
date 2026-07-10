"use client";

import Link from "next/link";
import { NavTabs } from "@/components/shared/NavTabs";
import { useTheme } from "@/hooks/useTheme";

export function PageShell({
  title,
  subtitle,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { theme, toggle } = useTheme();
  return (
    <main className="min-h-screen">
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{ background: "color-mix(in srgb, var(--surface) 82%, transparent)", borderColor: "var(--border)" }}
      >
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-3 px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-lg text-sm font-black text-white" style={{ background: "linear-gradient(135deg, var(--accent), var(--accent-ink))" }}>
              ◪
            </span>
            <span className="text-[15px] font-extrabold tracking-tight">Concall Drift</span>
          </Link>
          <div className="hidden sm:block">
            <NavTabs />
          </div>
          <div className="ml-auto flex items-center gap-2">
            {right}
            <button className="btn" onClick={toggle} aria-label="Toggle theme">
              {theme === "dark" ? "☀" : "☾"}
            </button>
          </div>
          <div className="w-full sm:hidden">
            <NavTabs />
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-[1440px] px-4 py-6">
        <div className="mb-5">
          <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
          {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
        </div>
        {children}
      </div>
    </main>
  );
}
