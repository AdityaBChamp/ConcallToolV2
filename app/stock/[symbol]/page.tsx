"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import type { Row, Symbol } from "@/lib/types";
import { PageShell } from "@/components/shared/PageShell";
import { DriftCell } from "@/components/shared/DriftCell";
import { DebutBadge, McapBadge } from "@/components/shared/Badges";
import { PriceLine, type PricePoint } from "@/components/charts/PriceLine";
import { WindowBars } from "@/components/charts/WindowBars";
import { formatLtp, formatPe, formatEventDate, formatEventTime } from "@/lib/utils/formatters";

interface Detail {
  symbol: Symbol;
  rows: Row[];
  history: PricePoint[];
}

function tradingViewUrl(s: Symbol): string {
  if (s.exchange === "BSE" && !s.nseCode) return `https://www.tradingview.com/symbols/BSE-${s.bseCode ?? s.ticker}/`;
  return `https://www.tradingview.com/symbols/NSE-${s.nseCode ?? s.ticker}/`;
}

export default function StockDetailPage() {
  const params = useParams<{ symbol: string }>();
  const symbol = (params?.symbol ?? "").toString().toUpperCase();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!symbol) return;
    setLoading(true);
    fetch(`/api/stock/${symbol}`)
      .then((r) => {
        if (r.status === 404) {
          setNotFound(true);
          return null;
        }
        return r.json();
      })
      .then((d: Detail | null) => d && setDetail(d))
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [symbol]);

  const latest = detail?.rows[0];
  const windowData = useMemo(
    () =>
      latest
        ? [
            { label: "Δ earn", value: latest.deltaEarn },
            { label: "1D", value: latest.deltaCall1D },
            { label: "2D", value: latest.deltaCall2D },
            { label: "3D", value: latest.deltaCall3D },
          ]
        : [],
    [latest]
  );

  if (loading) {
    return (
      <PageShell title={symbol}>
        <p className="py-20 text-center text-sm text-muted">Loading…</p>
      </PageShell>
    );
  }
  if (notFound || !detail) {
    return (
      <PageShell title={symbol} subtitle="Stock not found">
        <p className="py-20 text-center text-sm text-muted">No data for “{symbol}”. It may not have reported in the loaded quarters.</p>
      </PageShell>
    );
  }

  const s = detail.symbol;
  const debut = detail.rows.some((r) => r.isDebut);

  return (
    <PageShell
      title={s.ticker}
      subtitle={s.companyName}
      right={
        <a href={tradingViewUrl(s)} target="_blank" rel="noopener noreferrer" className="btn">
          TradingView ↗
        </a>
      }
    >
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-6">
        <Tile label="Exchange" value={s.exchange} />
        <Tile label="Sector" value={s.sector} />
        <Tile label="Market cap">
          <McapBadge cr={s.mCap / 1e7} />
        </Tile>
        <Tile label="PE" value={formatPe(s.pe)} />
        <Tile label="LTP" value={`₹${formatLtp(s.ltp)}`} />
        <Tile label="Status">{debut ? <DebutBadge /> : <span className="text-sm font-bold">Established</span>}</Tile>
      </div>

      <div className="mb-5 grid gap-4 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-2">
          <h3 className="mb-1 text-sm font-bold">Price — last ~6 months</h3>
          <p className="mb-2 text-xs text-muted">Dashed line marks the latest concall date.</p>
          <PriceLine points={detail.history} markerDate={latest?.concallDatetime?.slice(0, 10) ?? null} height={220} />
        </div>
        <div className="card p-4">
          <h3 className="mb-1 text-sm font-bold">Latest drift windows</h3>
          <p className="mb-2 text-xs text-muted">{latest ? `${latest.quarter} · ${formatEventDate(latest.concallDatetime)}` : "—"}</p>
          <WindowBars data={windowData} height={200} />
        </div>
      </div>

      <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Concall drift history</h2>
      <div className="card overflow-hidden">
        <div className="pcd-scroll overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-[10px] font-bold uppercase tracking-wide text-muted" style={{ background: "var(--surface-2)" }}>
                <th className="px-3 py-2.5 text-left">Quarter</th>
                <th className="px-3 py-2.5 text-left">Earn</th>
                <th className="px-3 py-2.5 text-left">Concall</th>
                <th className="px-3 py-2.5 text-right">Δ earn</th>
                <th className="px-3 py-2.5 text-right">1D</th>
                <th className="px-3 py-2.5 text-right">2D</th>
                <th className="px-3 py-2.5 text-right">3D</th>
                <th className="px-3 py-2.5 text-right">Baseline</th>
              </tr>
            </thead>
            <tbody>
              {detail.rows.map((r) => (
                <tr key={r.quarter} style={{ borderTop: "1px solid var(--border)" }}>
                  <td className="px-3 py-2 font-semibold">
                    {r.quarter}
                    {r.isDebut ? <DebutBadge /> : null}
                  </td>
                  <td className="tnum px-3 py-2">
                    <div>{formatEventDate(r.earnDate)}</div>
                    <div className="text-[11px] text-muted">{formatEventTime(r.earnDate)}</div>
                  </td>
                  <td className="tnum px-3 py-2">
                    <div>{formatEventDate(r.concallDatetime)}</div>
                    <div className="text-[11px] text-muted">{formatEventTime(r.concallDatetime)}</div>
                  </td>
                  <td className="px-3 py-2 text-right"><DriftCell value={r.deltaEarn} /></td>
                  <td className="px-3 py-2 text-right"><DriftCell value={r.deltaCall1D} /></td>
                  <td className="px-3 py-2 text-right"><DriftCell value={r.deltaCall2D} /></td>
                  <td className="px-3 py-2 text-right"><DriftCell value={r.deltaCall3D} /></td>
                  <td className="tnum px-3 py-2 text-right text-muted">{r.baselinePrice != null ? `₹${formatLtp(r.baselinePrice)}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </PageShell>
  );
}

function Tile({ label, value, children }: { label: string; value?: string; children?: React.ReactNode }) {
  return (
    <div className="card px-4 py-3">
      <div className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-sm font-bold">{children ?? value}</div>
    </div>
  );
}
