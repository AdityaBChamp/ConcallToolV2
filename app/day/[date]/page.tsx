"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import type { Row, Quarter } from "@/lib/types";
import { PageShell } from "@/components/shared/PageShell";
import { DataTable } from "@/components/dashboard/DataTable";
import { DEFAULT_VISIBILITY } from "@/lib/client/columns";
import { applySortAndMovement, type SortColumn, type SortConfig } from "@/lib/client/filters";
import { IST } from "@/lib/utils/formatters";

interface DayPayload {
  date: string;
  quarter: Quarter;
  rows: Row[];
  totalCount: number;
  hydrating: boolean;
}

function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function prettyDate(iso: string): string {
  try {
    return formatInTimeZone(new Date(`${iso}T06:00:00+05:30`), IST, "EEEE, dd-MMM-yyyy");
  } catch {
    return iso;
  }
}

export default function DayPage() {
  const params = useParams<{ date: string }>();
  const router = useRouter();
  const date = (params?.date ?? "").toString().slice(0, 10);

  const [data, setData] = useState<DayPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState<SortConfig>({ column: null, direction: "asc" });

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    setLoading(true);
    const poll = () =>
      fetch(`/api/day/${date}`)
        .then((r) => r.json())
        .then((d: DayPayload) => {
          if (!alive) return;
          setData(d);
          setLoading(false);
          if (d.hydrating) timer = setTimeout(poll, 2500);
        })
        .catch(() => alive && setLoading(false));
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [date]);

  const onSort = useCallback((col: SortColumn) => {
    setSort((prev) => {
      if (prev.column !== col) return { column: col, direction: "asc" };
      if (prev.direction === "asc") return { column: col, direction: "desc" };
      return { column: null, direction: "asc" };
    });
  }, []);

  const rows = useMemo(() => applySortAndMovement(data?.rows ?? [], sort, "ALL"), [data, sort]);

  return (
    <PageShell
      title={prettyDate(date)}
      subtitle={data ? `${data.totalCount} concall${data.totalCount === 1 ? "" : "s"} · ${data.quarter}` : "Concalls on this date"}
      right={
        <div className="flex items-center gap-1.5">
          <button className="btn" onClick={() => router.push(`/day/${shiftDate(date, -1)}`)} aria-label="Previous day">
            ← Prev
          </button>
          <input
            type="date"
            className="field"
            value={date}
            onChange={(e) => e.target.value && router.push(`/day/${e.target.value}`)}
          />
          <button className="btn" onClick={() => router.push(`/day/${shiftDate(date, 1)}`)} aria-label="Next day">
            Next →
          </button>
        </div>
      }
    >
      {loading && !data ? (
        <p className="py-20 text-center text-sm text-muted">
          <span className="animate-pulse">Loading {date}…</span>
        </p>
      ) : rows.length === 0 ? (
        <div className="py-20 text-center">
          <div className="text-3xl">📅</div>
          <p className="mt-2 text-sm text-muted">No concalls scheduled on {prettyDate(date)}.</p>
        </div>
      ) : (
        <>
          {data?.hydrating && (
            <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold text-muted">
              <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent)]" />
              Loading sector &amp; drift details…
            </div>
          )}
          {/* DataTable brings its own outer padding/card */}
          <div className="-mx-4">
            <DataTable rows={rows} columns={DEFAULT_VISIBILITY} viewMode="Comfy" sort={sort} onSort={onSort} />
          </div>
        </>
      )}
    </PageShell>
  );
}
