"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { EventsPayload, Quarter, StatusPayload } from "@/lib/types";
import { Header } from "@/components/dashboard/Header";
import { FiltersBar } from "@/components/dashboard/FiltersBar";
import { DataTable } from "@/components/dashboard/DataTable";
import { StatStrip } from "@/components/dashboard/StatStrip";
import {
  DEFAULT_FILTERS,
  applyFilters,
  applySortAndMovement,
  type FilterState,
  type SortColumn,
  type SortConfig,
} from "@/lib/client/filters";
import { DEFAULT_VISIBILITY, type ColKey, type ColumnVisibility } from "@/lib/client/columns";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { downloadCsv } from "@/lib/client/csv";
import { DEFAULT_QUARTER, SELECTABLE_QUARTERS } from "@/lib/utils/quarter-utils";
import { formatISODate } from "@/lib/utils/formatters";

type ViewMode = "Comfy" | "Compact";

export default function DashboardPage() {
  const [quarter, setQuarter] = useLocalStorage<Quarter>("pcd.quarter", DEFAULT_QUARTER);
  const [storedColumns, setColumns] = useLocalStorage<ColumnVisibility>("pcd.columns", DEFAULT_VISIBILITY);
  // Merge with defaults so columns added after a user's prefs were saved (e.g. PE)
  // are visible instead of undefined -> hidden.
  const columns = useMemo(() => ({ ...DEFAULT_VISIBILITY, ...storedColumns }), [storedColumns]);
  const [viewMode, setViewMode] = useLocalStorage<ViewMode>("pcd.view", "Comfy");
  const [theme, setTheme] = useState<"light" | "dark">("light");

  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS(quarter));
  const [sort, setSort] = useState<SortConfig>({ column: null, direction: "asc" });

  const [events, setEvents] = useState<EventsPayload | null>(null);
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [sectors, setSectors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Sync theme state with the class set by the pre-hydration script.
  useEffect(() => {
    setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        localStorage.setItem("pcd.theme", next);
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // Keep filter.quarter in sync when quarter selector changes.
  useEffect(() => {
    setFilters((f) => ({ ...f, quarter }));
    setSort({ column: null, direction: "asc" });
  }, [quarter]);

  // Load static-ish data once.
  useEffect(() => {
    fetch("/api/sectors")
      .then((r) => r.json())
      .then((d) => setSectors(d.sectors ?? []))
      .catch(() => setSectors([]));
  }, []);

  // Poll status every 30s.
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/status")
        .then((r) => r.json())
        .then((d) => alive && setStatus(d))
        .catch(() => {});
    load();
    const id = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  // Load events whenever quarter changes.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    let timer: ReturnType<typeof setTimeout>;
    const poll = () =>
      fetch(`/api/events?quarter=${quarter}`)
        .then((r) => {
          if (!r.ok) throw new Error(`events ${r.status}`);
          return r.json();
        })
        .then((d: EventsPayload) => {
          if (!alive) return;
          setEvents(d);
          setLoading(false);
          // While sector + drift fill in the background, re-poll every 2.5s.
          if (d.hydrating) timer = setTimeout(poll, 2500);
        })
        .catch((e) => {
          if (alive) {
            setError(String(e.message || e));
            setLoading(false);
          }
        });
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [quarter]);

  const update = useCallback((patch: Partial<FilterState>) => {
    setFilters((f) => ({ ...f, ...patch }));
  }, []);

  const onSort = useCallback((col: SortColumn) => {
    setSort((prev) => {
      if (prev.column !== col) return { column: col, direction: "asc" };
      if (prev.direction === "asc") return { column: col, direction: "desc" };
      return { column: null, direction: "asc" }; // third click clears
    });
  }, []);

  const rawRows = events?.rows ?? [];
  const filtered = useMemo(() => applyFilters(rawRows, filters), [rawRows, filters]);
  const sorted = useMemo(
    () => applySortAndMovement(filtered, sort, filters.movement),
    [filtered, sort, filters.movement]
  );

  const eventRange = useMemo(() => {
    const dates = sorted.map((r) => r.concallDatetime).filter(Boolean) as string[];
    if (dates.length === 0) return { min: null, max: null };
    dates.sort();
    return { min: formatISODate(dates[0]), max: formatISODate(dates[dates.length - 1]) };
  }, [sorted]);

  const baselineCount = useMemo(() => sorted.filter((r) => r.hasBaseline).length, [sorted]);

  const onToggleColumn = useCallback(
    (k: ColKey) => {
      setColumns((c) => {
        const merged = { ...DEFAULT_VISIBILITY, ...c };
        return { ...merged, [k]: !merged[k] };
      });
    },
    [setColumns]
  );

  const onExportCsv = useCallback(() => {
    const ok = downloadCsv(sorted, quarter);
    if (!ok) {
      setToast("No rows to export");
      setTimeout(() => setToast(null), 2500);
    }
  }, [sorted, quarter]);

  const finedgeDown = status?.feed.finedgeUnavailable;
  const earningsDown = status?.feed.earningsUnavailable;

  return (
    <main className="min-h-screen">
      <Header
        quarter={quarter}
        quarters={SELECTABLE_QUARTERS}
        onQuarter={setQuarter}
        viewMode={viewMode}
        onViewMode={setViewMode}
        columns={columns}
        onToggleColumn={onToggleColumn}
        onExportCsv={onExportCsv}
        theme={theme}
        onToggleTheme={toggleTheme}
        status={status}
      />

      <div className="mx-auto max-w-[1440px] px-4 pt-5">
        <h2 className="text-xl font-extrabold tracking-tight">
          {quarter} <span className="text-muted">Concall Drift</span>
        </h2>
      </div>

      <StatStrip rows={sorted} />

      <FiltersBar
        filters={filters}
        update={update}
        sectors={sectors}
        visibleCount={sorted.length}
        totalCount={events?.totalCount ?? 0}
        baselineCount={baselineCount}
        eventRange={eventRange}
      />

      {/* Banners */}
      <div className="mx-auto max-w-[1440px] px-4">
        {finedgeDown && status?.feed.finedgeLastSuccess ? (
          <Banner text={`Finedge feed unavailable — showing last successful snapshot from ${status.feed.finedgeLastSuccess}`} />
        ) : null}
        {earningsDown && status?.feed.earningsLastSuccess ? (
          <Banner text={`Earnings calendar unavailable — showing last successful snapshot from ${status.feed.earningsLastSuccess}`} />
        ) : null}
        {events?.hydrating ? (
          <div className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-muted">
            <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent)]" />
            Loading sector &amp; drift details… table updates live.
          </div>
        ) : null}
        {events?.hydration?.capped ? (
          <p className="mt-3 text-[11px] text-muted">
            Showing the {events.hydration.loaded} largest of {events.hydration.totalTickers} reporting
            stocks by market cap. Adjust <code className="rounded px-1" style={{ background: "var(--surface-2)" }}>FINEDGE_MAX_SYMBOLS</code> to change.
          </p>
        ) : null}
        {error ? <Banner text={`Failed to load events: ${error}`} tone="error" /> : null}
      </div>

      {loading && !events ? (
        <div className="mx-auto max-w-[1440px] px-4 py-20 text-center text-sm text-muted">
          <span className="inline-block animate-pulse">Loading events…</span>
        </div>
      ) : (
        <DataTable rows={sorted} columns={columns} viewMode={viewMode} sort={sort} onSort={onSort} />
      )}

      {toast ? (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-sm font-semibold shadow-pop" style={{ background: "var(--ink)", color: "var(--bg)" }}>
          {toast}
        </div>
      ) : null}

      <footer className="mx-auto max-w-[1440px] px-4 py-10 text-center text-[11px] text-muted">
        Post-Concall Announcement Drift · data via Finedge & Internal Prices · {status?.feed.usingMockData ? "demo dataset" : "live"}
      </footer>
    </main>
  );
}

function Banner({ text, tone = "warn" }: { text: string; tone?: "warn" | "error" }) {
  const isErr = tone === "error";
  return (
    <div
      className="mt-3 rounded-lg border px-3 py-2 text-xs font-semibold"
      style={{
        borderColor: isErr ? "var(--bad)" : "var(--border-strong)",
        background: isErr ? "var(--bad-tint)" : "var(--surface-2)",
        color: isErr ? "var(--bad-strong)" : "var(--ink-2)",
      }}
    >
      {text}
    </div>
  );
}
