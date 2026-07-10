"use client";

import { ChartTooltip, useChartTooltip } from "./ChartTooltip";
import { useElementWidth } from "@/hooks/useElementWidth";

export interface DivBar {
  label: string;
  value: number; // percent
  sub?: string;
}

// Horizontal diverging bar chart: positive → right (green), negative → left (red),
// centered on a zero axis. Used for sector average drift and mover rankings.
export function DivergingBars({
  data,
  rowHeight = 30,
  labelWidth = 104,
  unit = "%",
}: {
  data: DivBar[];
  rowHeight?: number;
  labelWidth?: number;
  unit?: string;
}) {
  const { ref, width } = useElementWidth();
  const { tip, show, hide } = useChartTooltip();
  if (data.length === 0) return <p className="py-6 text-center text-xs text-muted">No data</p>;

  const barH = rowHeight - 10;
  const totalH = data.length * rowHeight;
  const max = Math.max(1, ...data.map((d) => Math.abs(d.value)));
  const W = width || 640;
  const valuePad = 46;
  const plotLeft = labelWidth;
  const plotW = Math.max(40, W - plotLeft - valuePad);
  const mid = plotLeft + plotW / 2;

  return (
    <div ref={ref} className="relative w-full">
      {width > 0 && (
        <svg width={W} height={totalH} role="img">
          <line x1={mid} x2={mid} y1={0} y2={totalH} stroke="var(--border-strong)" strokeWidth={1} />
          {data.map((d, i) => {
            const y = i * rowHeight;
            const w = (Math.abs(d.value) / max) * (plotW / 2);
            const pos = d.value >= 0;
            const x = pos ? mid : mid - w;
            const color = pos ? "var(--good)" : "var(--bad)";
            return (
              <g
                key={d.label}
                onMouseMove={(e) => {
                  const r = ref.current!.getBoundingClientRect();
                  show(
                    e.clientX - r.left,
                    e.clientY - r.top,
                    <span>
                      <b>{d.label}</b> · {pos ? "+" : ""}
                      {d.value.toFixed(1)}
                      {unit}
                      {d.sub ? ` · ${d.sub}` : ""}
                    </span>
                  );
                }}
                onMouseLeave={hide}
              >
                <rect x={0} y={y} width={W} height={rowHeight} fill="transparent" />
                <text x={plotLeft - 10} y={y + rowHeight / 2} dy="0.32em" textAnchor="end" fontSize={12} fill="var(--ink-2)">
                  {d.label}
                </text>
                <rect x={x} y={y + 5} width={Math.max(w, 1.5)} height={barH} rx={4} fill={color} />
                <text
                  x={pos ? x + w + 6 : x - 6}
                  y={y + rowHeight / 2}
                  dy="0.32em"
                  textAnchor={pos ? "start" : "end"}
                  fontSize={11}
                  fontWeight={600}
                  fill="var(--ink-2)"
                  className="tnum"
                >
                  {pos ? "+" : ""}
                  {d.value.toFixed(1)}
                  {unit}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      <ChartTooltip tip={tip} />
    </div>
  );
}
