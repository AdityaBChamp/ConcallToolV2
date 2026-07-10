"use client";

import { ChartTooltip, useChartTooltip } from "./ChartTooltip";
import { useElementWidth } from "@/hooks/useElementWidth";

// Distribution of a signed measure (e.g. 3D drift) into fixed bins.
// Bars are colored by the sign of the bin (green right of zero, red left, gray at 0).
export function Histogram({
  values,
  binSize = 2,
  height = 150,
  unit = "%",
}: {
  values: number[];
  binSize?: number;
  height?: number;
  unit?: string;
}) {
  const { ref, width } = useElementWidth();
  const { tip, show, hide } = useChartTooltip();
  if (values.length === 0) return <p className="py-6 text-center text-xs text-muted">No data</p>;

  const lo = Math.floor(Math.min(...values, -1) / binSize) * binSize;
  const hi = Math.ceil(Math.max(...values, 1) / binSize) * binSize;
  const nBins = Math.max(1, Math.round((hi - lo) / binSize));
  const bins = new Array(nBins).fill(0);
  for (const v of values) {
    let idx = Math.floor((v - lo) / binSize);
    if (idx < 0) idx = 0;
    if (idx >= nBins) idx = nBins - 1;
    bins[idx]++;
  }
  const maxCount = Math.max(1, ...bins);

  const W = width || 640;
  const padB = 18;
  const plotH = height - padB;
  const bw = W / nBins;

  return (
    <div ref={ref} className="relative w-full">
      {width > 0 && (
        <svg width={W} height={height} role="img">
          {/* zero gridline */}
          {(() => {
            const zx = ((0 - lo) / (hi - lo)) * W;
            return <line x1={zx} x2={zx} y1={0} y2={plotH} stroke="var(--border-strong)" strokeWidth={1} strokeDasharray="3 3" />;
          })()}
          {bins.map((c, i) => {
            const binLo = lo + i * binSize;
            const h = (c / maxCount) * (plotH - 6);
            const x = i * bw;
            const mid = binLo + binSize / 2;
            const color = mid > 0.001 ? "var(--good)" : mid < -0.001 ? "var(--bad)" : "var(--muted)";
            return (
              <g
                key={i}
                onMouseMove={(e) => {
                  const r = ref.current!.getBoundingClientRect();
                  show(
                    e.clientX - r.left,
                    e.clientY - r.top,
                    <span>
                      {binLo.toFixed(0)}
                      {unit} to {(binLo + binSize).toFixed(0)}
                      {unit} · <b>{c}</b> {c === 1 ? "stock" : "stocks"}
                    </span>
                  );
                }}
                onMouseLeave={hide}
              >
                <rect x={x} y={0} width={bw} height={height} fill="transparent" />
                <rect x={x + 1} y={plotH - h} width={Math.max(bw - 2, 1)} height={h} rx={3} fill={color} opacity={0.9} />
              </g>
            );
          })}
          {/* axis labels */}
          <text x={0} y={height - 4} fontSize={10} fill="var(--muted)" className="tnum">
            {lo}
            {unit}
          </text>
          <text x={W} y={height - 4} fontSize={10} fill="var(--muted)" textAnchor="end" className="tnum">
            {hi}
            {unit}
          </text>
        </svg>
      )}
      <ChartTooltip tip={tip} />
    </div>
  );
}
