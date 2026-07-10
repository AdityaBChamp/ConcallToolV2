"use client";

import type { Row } from "@/lib/types";
import type { ColumnVisibility } from "@/lib/client/columns";
import type { SortColumn, SortConfig } from "@/lib/client/filters";
import Link from "next/link";
import { DriftCell } from "@/components/shared/DriftCell";
import { DebutBadge, McapBadge } from "@/components/shared/Badges";
import { formatLtp, formatEventDate, formatEventTime, formatPe } from "@/lib/utils/formatters";

type ViewMode = "Comfy" | "Compact";

interface DataTableProps {
  rows: Row[];
  columns: ColumnVisibility;
  viewMode: ViewMode;
  sort: SortConfig;
  onSort: (col: SortColumn) => void;
}

function tradingViewUrl(r: Row): string {
  if (r.exchange === "BSE" && !r.nseCode) return `https://www.tradingview.com/symbols/BSE-${r.bseCode ?? r.ticker}/`;
  return `https://www.tradingview.com/symbols/NSE-${r.nseCode ?? r.ticker}/`;
}

function Th({
  label,
  col,
  sort,
  onSort,
  align = "left",
}: {
  label: string;
  col?: SortColumn;
  sort: SortConfig;
  onSort: (c: SortColumn) => void;
  align?: "left" | "right";
}) {
  const active = col && sort.column === col;
  const arrow = active ? (sort.direction === "asc" ? "↑" : "↓") : "";
  return (
    <th
      className={`sticky top-0 z-[1] whitespace-nowrap px-2 py-2.5 text-[10px] font-bold uppercase tracking-wide ${
        align === "right" ? "text-right" : "text-left"
      } ${col ? "cursor-pointer select-none" : ""}`}
      style={{ background: "var(--surface-2)", color: active ? "var(--ink)" : "var(--muted)" }}
      onClick={col ? () => onSort(col) : undefined}
    >
      {label} {arrow && <span style={{ color: "var(--accent)" }}>{arrow}</span>}
    </th>
  );
}

export function DataTable({ rows, columns, viewMode, sort, onSort }: DataTableProps) {
  const pad = viewMode === "Compact" ? "py-1.5" : "py-3";
  const cell = `px-2 ${pad} align-middle`;

  if (rows.length === 0) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-20 text-center">
        <div className="text-3xl">🔍</div>
        <p className="mt-2 text-sm text-muted">No events match the current filters.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-4">
      <div className="card overflow-hidden">
        <div className="pcd-scroll overflow-x-auto">
          <table className="min-w-full border-collapse text-sm">
            <thead>
              <tr style={{ borderBottom: "1px solid var(--border)" }}>
                <Th label="Ticker" col="ticker" sort={sort} onSort={onSort} />
                {columns.company ? <Th label="Company" col="companyName" sort={sort} onSort={onSort} /> : null}
                {columns.sector ? <Th label="Sector" col="sector" sort={sort} onSort={onSort} /> : null}
                {columns.mcap ? <Th label="MCap" col="mCapCr" sort={sort} onSort={onSort} align="right" /> : null}
                {columns.pe ? <Th label="PE" col="pe" sort={sort} onSort={onSort} align="right" /> : null}
                {columns.ltp ? <Th label="LTP" col="ltp" sort={sort} onSort={onSort} align="right" /> : null}
                {columns.earn ? <Th label="Earn" col="earnDate" sort={sort} onSort={onSort} /> : null}
                {columns.concall ? <Th label="Concall" col="concallDatetime" sort={sort} onSort={onSort} /> : null}
                {columns.deltaEarn ? <Th label="Δ earn" col="deltaEarn" sort={sort} onSort={onSort} align="right" /> : null}
                {columns.deltaCall ? <Th label="Δ call · 1D / 2D / 3D" col="deltaCall1D" sort={sort} onSort={onSort} align="right" /> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.ticker}-${r.quarter}`} className="transition-colors hover:bg-[var(--surface-2)]" style={{ borderBottom: "1px solid var(--border)" }}>
                  <td className={cell}>
                    <div className="flex items-center">
                      <Link href={`/stock/${r.ticker}`} className="font-bold hover:underline" style={{ color: "var(--ink)" }}>
                        {r.ticker}
                      </Link>
                      <a href={tradingViewUrl(r)} target="_blank" rel="noopener noreferrer" className="ml-1 text-muted hover:text-[var(--accent)]" title="Open in TradingView">
                        ↗
                      </a>
                      {r.isDebut ? <DebutBadge /> : null}
                    </div>
                  </td>
                  {columns.company ? (
                    <td className={`${cell} max-w-[150px] truncate text-ink-2`} title={r.companyName}>
                      {r.companyName}
                    </td>
                  ) : null}
                  {columns.sector ? <td className={`${cell} whitespace-nowrap text-muted`}>{r.sector}</td> : null}
                  {columns.mcap ? (
                    <td className={`${cell} whitespace-nowrap text-right`}>
                      <McapBadge cr={r.mCapCr} />
                    </td>
                  ) : null}
                  {columns.pe ? <td className={`${cell} tnum text-right`}>{formatPe(r.pe)}</td> : null}
                  {columns.ltp ? <td className={`${cell} tnum text-right`}>{formatLtp(r.ltp)}</td> : null}
                  {columns.earn ? (
                    <td className={`${cell} tnum whitespace-nowrap text-ink-2`}>
                      <div className="leading-tight">
                        <div>{formatEventDate(r.earnDate)}</div>
                        <div className="text-[11px] text-muted">{formatEventTime(r.earnDate)}</div>
                      </div>
                    </td>
                  ) : null}
                  {columns.concall ? (
                    <td className={`${cell} tnum whitespace-nowrap text-ink-2`}>
                      <div className="leading-tight">
                        <div>{formatEventDate(r.concallDatetime)}</div>
                        <div className="text-[11px] text-muted">{formatEventTime(r.concallDatetime)}</div>
                      </div>
                    </td>
                  ) : null}
                  {columns.deltaEarn ? (
                    <td className={`${cell} text-right`}>
                      <DriftCell value={r.deltaEarn} />
                    </td>
                  ) : null}
                  {columns.deltaCall ? (
                    <td className={`${cell} whitespace-nowrap text-right`}>
                      <div className="inline-flex gap-2">
                        {[r.deltaCall1D, r.deltaCall2D, r.deltaCall3D].map((v, i) => (
                          <span key={i} className="inline-flex w-12 flex-col items-end">
                            <span className="text-[8px] font-semibold uppercase text-muted">{["1d", "2d", "3d"][i]}</span>
                            <DriftCell value={v} strong={i === 2} />
                          </span>
                        ))}
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
