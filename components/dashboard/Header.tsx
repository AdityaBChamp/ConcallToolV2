"use client";

import { useEffect, useState } from "react";
import type { Quarter, StatusPayload } from "@/lib/types";
import { COLUMNS, type ColKey, type ColumnVisibility } from "@/lib/client/columns";
import { StatusIndicators } from "./StatusIndicators";
import { NavTabs } from "@/components/shared/NavTabs";
import { formatClock } from "@/lib/utils/formatters";

type ViewMode = "Comfy" | "Compact";

interface HeaderProps {
  quarter: Quarter;
  quarters: Quarter[];
  onQuarter: (q: Quarter) => void;
  viewMode: ViewMode;
  onViewMode: (v: ViewMode) => void;
  columns: ColumnVisibility;
  onToggleColumn: (k: ColKey) => void;
  onExportCsv: () => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  status: StatusPayload | null;
}

function Clock() {
  const [now, setNow] = useState("");
  useEffect(() => {
    const tick = () => setNow(formatClock(new Date()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return <span className="tnum text-xs text-muted">{now}</span>;
}

function Segmented({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex rounded-lg border p-0.5" style={{ background: "var(--surface-2)", borderColor: "var(--border-strong)" }}>
      {options.map((o) => (
        <button
          key={o}
          onClick={() => onChange(o)}
          className="rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide transition"
          style={value === o ? { background: "var(--surface)", color: "var(--ink)", boxShadow: "0 1px 2px rgba(11,11,11,0.06)" } : { color: "var(--muted)" }}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

export function Header(props: HeaderProps) {
  const { quarter, quarters, viewMode, columns, theme } = props;
  const [colsOpen, setColsOpen] = useState(false);

  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur-md"
      style={{ background: "color-mix(in srgb, var(--surface) 82%, transparent)", borderColor: "var(--border)" }}
    >
      <div className="mx-auto max-w-[1440px] px-4 py-3">
        {/* Top row: brand + nav + status */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="grid h-8 w-8 place-items-center rounded-lg text-sm font-black text-white"
              style={{ background: "linear-gradient(135deg, var(--accent), var(--accent-ink))" }}
            >
              ◪
            </span>
            <div className="leading-tight">
              <div className="text-[15px] font-extrabold tracking-tight">Concall Drift</div>
              <div className="text-[9px] font-semibold uppercase tracking-[0.18em] text-muted">NSE · BSE analytics</div>
            </div>
          </div>
          <div className="hidden md:block">
            <NavTabs />
          </div>
          <div className="ml-auto flex items-center gap-3">
            <StatusIndicators status={props.status} />
          </div>
        </div>

        {/* Mobile nav */}
        <div className="mt-2 md:hidden">
          <NavTabs />
        </div>

        {/* Toolbar */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select value={quarter} onChange={(e) => props.onQuarter(e.target.value as Quarter)} className="field font-semibold" aria-label="Quarter">
            {quarters.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>

          <Segmented value={viewMode} options={["Comfy", "Compact"]} onChange={(v) => props.onViewMode(v as ViewMode)} />

          <div className="relative">
            <button className="btn" onClick={() => setColsOpen((o) => !o)}>
              Columns
              <span className="text-muted">▾</span>
            </button>
            {colsOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setColsOpen(false)} />
                <div className="card absolute z-20 mt-1.5 w-48 p-1.5 shadow-pop">
                  {COLUMNS.map((c) => (
                    <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-[var(--surface-2)]">
                      <input type="checkbox" checked={columns[c.key]} disabled={c.always} onChange={() => props.onToggleColumn(c.key)} className="accent-[var(--accent)]" />
                      <span className={c.always ? "text-muted" : ""}>{c.label}</span>
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>

          <button className="btn" onClick={props.onExportCsv}>
            ↓ CSV
          </button>

          <button className="btn" onClick={props.onToggleTheme} aria-label="Toggle theme">
            {theme === "dark" ? "☀" : "☾"}
          </button>

          <div className="ml-auto">
            <Clock />
          </div>
        </div>
      </div>
    </header>
  );
}
