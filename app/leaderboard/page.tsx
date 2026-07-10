"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { EventsPayload, Quarter, Row } from "@/lib/types";
import { PageShell } from "@/components/shared/PageShell";
import { DriftCell } from "@/components/shared/DriftCell";
import { DebutBadge } from "@/components/shared/Badges";
import { DivergingBars, type DivBar } from "@/components/charts/DivergingBars";
import { SELECTABLE_QUARTERS, DEFAULT_QUARTER } from "@/lib/utils/quarter-utils";

const TOP_N = 10;

export default function LeaderboardPage() {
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

  const { gainers, losers } = useMemo(() => {
    const withDrift = rows.filter((r) => r.deltaCall3D != null);
    const gainers = [...withDrift].filter((r) => r.deltaCall3D! > 0).sort((a, b) => b.deltaCall3D! - a.deltaCall3D!).slice(0, TOP_N);
    const losers = [...withDrift].filter((r) => r.deltaCall3D! < 0).sort((a, b) => a.deltaCall3D! - b.deltaCall3D!).slice(0, TOP_N);
    return { gainers, losers };
  }, [rows]);

  const moverBars: DivBar[] = useMemo(() => {
    const top = [...gainers.slice(0, 6), ...losers.slice(0, 6)].sort((a, b) => b.deltaCall3D! - a.deltaCall3D!);
    return top.map((r) => ({ label: r.ticker, value: r.deltaCall3D!, sub: r.companyName }));
  }, [gainers, losers]);

  return (
    <PageShell
      title="Leaderboard"
      subtitle={`Biggest 3-day post-concall movers · ${quarter}`}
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
      ) : gainers.length === 0 && losers.length === 0 ? (
        <p className="py-20 text-center text-sm text-muted">No stocks have completed a 3-day window in {quarter} yet.</p>
      ) : (
        <div className="space-y-5">
          {moverBars.length > 0 && (
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-bold">Top movers · 3D drift</h3>
              <DivergingBars data={moverBars} />
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <Board title="Top gainers" tone="good" rows={gainers} />
            <Board title="Top losers" tone="bad" rows={losers} />
          </div>
        </div>
      )}
    </PageShell>
  );
}

function Board({ title, tone, rows }: { title: string; tone: "good" | "bad"; rows: Row[] }) {
  const color = tone === "good" ? "var(--good-strong)" : "var(--bad-strong)";
  const tint = tone === "good" ? "var(--good-tint)" : "var(--bad-tint)";
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5" style={{ background: tint, color }}>
        <span className="text-sm font-bold">{tone === "good" ? "▲ " : "▼ "}{title}</span>
        <span className="text-xs font-semibold opacity-70">{rows.length}</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted">None yet.</p>
      ) : (
        <ol>
          {rows.map((r, i) => (
            <li key={r.ticker} className="flex items-center gap-3 px-4 py-2.5 hover:bg-[var(--surface-2)]" style={{ borderTop: i ? "1px solid var(--border)" : "none" }}>
              <span className="tnum w-5 text-right text-xs font-bold text-muted">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center">
                  <Link href={`/stock/${r.ticker}`} className="font-bold hover:underline">
                    {r.ticker}
                  </Link>
                  {r.isDebut ? <DebutBadge /> : null}
                </div>
                <div className="truncate text-xs text-muted">{r.companyName}</div>
              </div>
              <div className="text-right">
                <div className="text-base font-bold">
                  <DriftCell value={r.deltaCall3D} />
                </div>
                <div className="text-[10px] text-muted">
                  1D <DriftCell value={r.deltaCall1D} strong={false} /> · 2D <DriftCell value={r.deltaCall2D} strong={false} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
