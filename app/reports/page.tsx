"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { EventsPayload, Quarter, Row } from "@/lib/types";
import { PageShell } from "@/components/shared/PageShell";
import { DriftCell } from "@/components/shared/DriftCell";
import { DivergingBars, type DivBar } from "@/components/charts/DivergingBars";
import { Histogram } from "@/components/charts/Histogram";
import { SELECTABLE_QUARTERS, DEFAULT_QUARTER } from "@/lib/utils/quarter-utils";

const avg = (nums: number[]): number | null => (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null);

interface SectorStat {
  sector: string;
  count: number;
  avgEarn: number | null;
  avg1D: number | null;
  avg3D: number | null;
  best: Row | null;
  worst: Row | null;
}

export default function ReportsPage() {
  const [quarter, setQuarter] = useState<Quarter>(DEFAULT_QUARTER);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/events?quarter=${quarter}`)
      .then((r) => r.json())
      .then((d: EventsPayload) => setRows(d.rows ?? []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [quarter]);

  const d3values = useMemo(() => rows.map((r) => r.deltaCall3D).filter((v): v is number => v != null), [rows]);

  const summary = useMemo(() => {
    const positive = d3values.filter((v) => v > 0).length;
    return {
      total: rows.length,
      withBaseline: rows.filter((r) => r.hasBaseline).length,
      avg3D: avg(d3values),
      pctPositive: d3values.length ? (positive / d3values.length) * 100 : null,
      debuts: rows.filter((r) => r.isDebut).length,
    };
  }, [rows, d3values]);

  const sectorStats = useMemo<SectorStat[]>(() => {
    const map = new Map<string, Row[]>();
    for (const r of rows) {
      const arr = map.get(r.sector) ?? [];
      arr.push(r);
      map.set(r.sector, arr);
    }
    const stats: SectorStat[] = [];
    for (const [sector, list] of map) {
      const withD3 = list.filter((r) => r.deltaCall3D != null);
      const sorted = [...withD3].sort((a, b) => b.deltaCall3D! - a.deltaCall3D!);
      stats.push({
        sector,
        count: list.length,
        avgEarn: avg(list.map((r) => r.deltaEarn).filter((v): v is number => v != null)),
        avg1D: avg(list.map((r) => r.deltaCall1D).filter((v): v is number => v != null)),
        avg3D: avg(withD3.map((r) => r.deltaCall3D!)),
        best: sorted[0] ?? null,
        worst: sorted.length ? sorted[sorted.length - 1] : null,
      });
    }
    return stats.sort((a, b) => (b.avg3D ?? -Infinity) - (a.avg3D ?? -Infinity));
  }, [rows]);

  const sectorBars: DivBar[] = useMemo(
    () => sectorStats.filter((s) => s.avg3D != null).map((s) => ({ label: s.sector, value: s.avg3D!, sub: `${s.count} stocks` })),
    [sectorStats]
  );

  return (
    <PageShell
      title="Reports & Analytics"
      subtitle={`Sector-level post-concall drift · ${quarter}`}
      right={
        <select value={quarter} onChange={(e) => setQuarter(e.target.value as Quarter)} className="field font-semibold">
          {SELECTABLE_QUARTERS.map((q) => (
            <option key={q} value={q}>
              {q}
            </option>
          ))}
        </select>
      }
    >
      {loading ? (
        <p className="py-20 text-center text-sm text-muted">Loading…</p>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Tile label="Events" value={String(summary.total)} />
            <Tile label="With baseline" value={String(summary.withBaseline)} />
            <Tile label="Debuts" value={String(summary.debuts)} />
            <Tile
              label="Avg 3D drift"
              value={summary.avg3D == null ? "—" : `${summary.avg3D >= 0 ? "+" : ""}${summary.avg3D.toFixed(1)}%`}
              tone={summary.avg3D == null ? undefined : summary.avg3D >= 0 ? "good" : "bad"}
            />
            <Tile label="% positive 3D" value={summary.pctPositive == null ? "—" : `${summary.pctPositive.toFixed(0)}%`} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-1 text-sm font-bold">Average 3D drift by sector</h3>
              <p className="mb-3 text-xs text-muted">Mean post-concall move per sector, best to worst.</p>
              <DivergingBars data={sectorBars} />
            </div>
            <div className="card p-4">
              <h3 className="mb-1 text-sm font-bold">3D drift distribution</h3>
              <p className="mb-3 text-xs text-muted">How many stocks landed in each drift band.</p>
              {d3values.length >= 3 ? <Histogram values={d3values} binSize={2} height={220} /> : <p className="py-16 text-center text-xs text-muted">Not enough reported stocks yet for {quarter}.</p>}
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="pcd-scroll overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="text-[10px] font-bold uppercase tracking-wide text-muted" style={{ background: "var(--surface-2)" }}>
                    <th className="px-3 py-2.5 text-left">Sector</th>
                    <th className="px-3 py-2.5 text-right">Count</th>
                    <th className="px-3 py-2.5 text-right">Avg Δ earn</th>
                    <th className="px-3 py-2.5 text-right">Avg 1D</th>
                    <th className="px-3 py-2.5 text-right">Avg 3D</th>
                    <th className="px-3 py-2.5 text-left">Best (3D)</th>
                    <th className="px-3 py-2.5 text-left">Worst (3D)</th>
                  </tr>
                </thead>
                <tbody>
                  {sectorStats.map((s) => (
                    <tr key={s.sector} style={{ borderTop: "1px solid var(--border)" }}>
                      <td className="px-3 py-2 font-semibold">{s.sector}</td>
                      <td className="tnum px-3 py-2 text-right text-ink-2">{s.count}</td>
                      <td className="px-3 py-2 text-right"><DriftCell value={s.avgEarn} strong={false} /></td>
                      <td className="px-3 py-2 text-right"><DriftCell value={s.avg1D} strong={false} /></td>
                      <td className="px-3 py-2 text-right"><DriftCell value={s.avg3D} strong={false} /></td>
                      <td className="px-3 py-2">{s.best ? <Perf row={s.best} /> : <span className="text-muted">—</span>}</td>
                      <td className="px-3 py-2">{s.worst ? <Perf row={s.worst} /> : <span className="text-muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  const color = tone === "good" ? "var(--good-strong)" : tone === "bad" ? "var(--bad-strong)" : "var(--ink)";
  return (
    <div className="card px-4 py-3">
      <div className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</div>
      <div className="tnum mt-1 text-2xl font-extrabold" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

function Perf({ row }: { row: Row }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Link href={`/stock/${row.ticker}`} className="font-semibold hover:underline">
        {row.ticker}
      </Link>
      <DriftCell value={row.deltaCall3D} strong={false} />
    </span>
  );
}
