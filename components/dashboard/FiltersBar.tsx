"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { FilterState, DateRangeType, Movement, DebutFilter } from "@/lib/client/filters";
import { todayIST } from "@/lib/client/filters";

interface FiltersBarProps {
  filters: FilterState;
  update: (patch: Partial<FilterState>) => void;
  sectors: string[];
  visibleCount: number;
  totalCount: number;
  baselineCount: number;
  eventRange: { min: string | null; max: string | null };
}

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="rounded-full px-3 py-1 text-xs font-semibold transition"
      style={
        active
          ? { background: "var(--ink)", color: "var(--bg)" }
          : { background: "var(--surface)", color: "var(--ink-2)", border: "1px solid var(--border-strong)" }
      }
    >
      {children}
    </button>
  );
}

// Multi-day / context ranges stay inline on the dashboard.
const DATE_RANGES: { key: DateRangeType; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "Today", label: "Today" },
  { key: "Next7Days", label: "Next 7" },
  { key: "Last7Days", label: "Last 7" },
];

function shiftISO(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

const MOVEMENTS: { key: Movement; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "TOP_GAINERS", label: "▲ Gainers" },
  { key: "TOP_LOSERS", label: "▼ Losers" },
];

export function FiltersBar(props: FiltersBarProps) {
  const { filters, update, sectors } = props;
  const router = useRouter();
  const [searchLocal, setSearchLocal] = useState(filters.search);
  const today = todayIST();

  useEffect(() => {
    const id = setTimeout(() => update({ search: searchLocal }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchLocal]);

  return (
    <section className="border-b" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
      <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {MOVEMENTS.map((m) => (
            <Pill key={m.key} active={filters.movement === m.key} onClick={() => update({ movement: m.key })}>
              {m.label}
            </Pill>
          ))}
          <span className="mx-1 h-5 w-px" style={{ background: "var(--border-strong)" }} />
          {DATE_RANGES.map((d) => (
            <Pill key={d.key} active={filters.dateRange === d.key} onClick={() => update({ dateRange: d.key })}>
              {d.label}
            </Pill>
          ))}
          <span className="mx-1 h-5 w-px" style={{ background: "var(--border-strong)" }} />
          {/* Single-day views open in a dedicated page */}
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Day view →</span>
          <button className="btn !py-1" onClick={() => router.push(`/day/${shiftISO(today, -1)}`)}>
            Yesterday
          </button>
          <button className="btn !py-1" onClick={() => router.push(`/day/${shiftISO(today, 1)}`)}>
            Tomorrow
          </button>
          <input
            type="date"
            className="field"
            aria-label="Open a specific date"
            onChange={(e) => e.target.value && router.push(`/day/${e.target.value}`)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">MCap Cr</span>
            <input
              type="number"
              placeholder="min"
              className="field w-20 tnum"
              value={filters.mcapMin ?? ""}
              onChange={(e) => update({ mcapMin: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })}
            />
            <span className="text-muted">–</span>
            <input
              type="number"
              placeholder="max"
              className="field w-24 tnum"
              value={filters.mcapMax ?? ""}
              onChange={(e) => update({ mcapMax: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })}
            />
          </div>

          <select className="field" value={filters.sector ?? ""} onChange={(e) => update({ sector: e.target.value || null })}>
            <option value="">All sectors</option>
            {sectors.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select className="field" value={filters.debut} onChange={(e) => update({ debut: e.target.value as DebutFilter })} aria-label="Debut filter">
            <option value="Include">Debut: Include</option>
            <option value="Exclude">Debut: Exclude</option>
            <option value="Only">Debut: Only</option>
          </select>

          <div className="relative min-w-[200px] flex-1">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted">⌕</span>
            <input
              type="search"
              placeholder="Search ticker or company…"
              className="field w-full pl-7"
              value={searchLocal}
              onChange={(e) => setSearchLocal(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] font-semibold text-muted">
          <span>
            <span className="text-ink-2">{props.visibleCount}</span> of {props.totalCount} stocks
          </span>
          <span>
            <span className="text-ink-2">{props.baselineCount}</span> with baseline
          </span>
          <span className="tnum">
            {props.eventRange.min ?? "—"} → {props.eventRange.max ?? "—"}
          </span>
        </div>
      </div>
    </section>
  );
}
