"use client";

import { useMemo } from "react";
import type { Row } from "@/lib/types";
import { Histogram } from "@/components/charts/Histogram";

function Tile({ label, value, tone, hint }: { label: string; value: string; tone?: "good" | "bad"; hint?: string }) {
  const color = tone === "good" ? "var(--good-strong)" : tone === "bad" ? "var(--bad-strong)" : "var(--ink)";
  return (
    <div className="card px-4 py-3">
      <div className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</div>
      <div className="tnum mt-1 text-2xl font-extrabold leading-none" style={{ color }}>
        {value}
      </div>
      {hint ? <div className="mt-1 text-[11px] text-muted">{hint}</div> : null}
    </div>
  );
}

export function StatStrip({ rows }: { rows: Row[] }) {
  const s = useMemo(() => {
    const d3 = rows.map((r) => r.deltaCall3D).filter((v): v is number => v != null);
    const reported = rows.filter((r) => r.deltaCall1D != null).length;
    const gainers = rows.filter((r) => r.deltaCall1D != null && r.deltaCall1D > 0).length;
    const losers = rows.filter((r) => r.deltaCall1D != null && r.deltaCall1D < 0).length;
    const avg3 = d3.length ? d3.reduce((a, b) => a + b, 0) / d3.length : null;
    return { total: rows.length, reported, gainers, losers, avg3, d3 };
  }, [rows]);

  return (
    <div className="mx-auto max-w-[1440px] px-4 pt-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-5">
        <Tile label="Events" value={String(s.total)} hint={`${s.reported} reported`} />
        <Tile label="Gainers (1D)" value={String(s.gainers)} tone="good" />
        <Tile label="Losers (1D)" value={String(s.losers)} tone="bad" />
        <Tile
          label="Avg 3D drift"
          value={s.avg3 == null ? "—" : `${s.avg3 >= 0 ? "+" : ""}${s.avg3.toFixed(1)}%`}
          tone={s.avg3 == null ? undefined : s.avg3 >= 0 ? "good" : "bad"}
          hint="reported stocks"
        />
        <div className="card col-span-2 px-4 py-2 md:col-span-4 lg:col-span-1">
          <div className="text-[10px] font-bold uppercase tracking-wide text-muted">3D drift spread</div>
          {s.d3.length >= 3 ? (
            <Histogram values={s.d3} height={54} binSize={3} />
          ) : (
            <div className="grid h-[54px] place-items-center text-[11px] text-muted">awaiting results</div>
          )}
        </div>
      </div>
    </div>
  );
}
