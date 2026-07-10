"use client";

import { ChartTooltip, useChartTooltip } from "./ChartTooltip";
import { useElementWidth } from "@/hooks/useElementWidth";

export interface WindowBar {
  label: string;
  value: number | null;
}

// Vertical bars for a single stock's drift windows (Δ earn, 1D, 2D, 3D),
// growing up (green) / down (red) from a centered zero baseline.
export function WindowBars({ data, height = 170 }: { data: WindowBar[]; height?: number }) {
  const { ref, width } = useElementWidth();
  const { tip, show, hide } = useChartTooltip();
  const present = data.filter((d) => d.value != null) as { label: string; value: number }[];
  if (present.length === 0) return <p className="py-6 text-center text-xs text-muted">No drift data yet</p>;

  const W = width || 480;
  const padT = 16;
  const padB = 22;
  const plotH = height - padT - padB;
  const zeroY = padT + plotH / 2;
  const max = Math.max(1, ...data.map((d) => Math.abs(d.value ?? 0)));
  const n = data.length;
  const slot = W / n;
  const bw = Math.min(56, slot * 0.5);

  return (
    <div ref={ref} className="relative w-full">
      {width > 0 && (
        <svg width={W} height={height} role="img">
          <line x1={0} x2={W} y1={zeroY} y2={zeroY} stroke="var(--border-strong)" strokeWidth={1} />
          {data.map((d, i) => {
            const cx = slot * i + slot / 2;
            if (d.value == null) {
              return (
                <text key={d.label} x={cx} y={zeroY - 6} textAnchor="middle" fontSize={11} fill="var(--muted)">
                  —
                </text>
              );
            }
            const pos = d.value >= 0;
            const h = (Math.abs(d.value) / max) * (plotH / 2 - 6);
            const y = pos ? zeroY - h : zeroY;
            const color = pos ? "var(--good)" : "var(--bad)";
            return (
              <g
                key={d.label}
                onMouseMove={(e) => {
                  const r = ref.current!.getBoundingClientRect();
                  show(e.clientX - r.left, e.clientY - r.top, (
                    <span>
                      <b>{d.label}</b> · {pos ? "+" : ""}
                      {d.value!.toFixed(1)}%
                    </span>
                  ));
                }}
                onMouseLeave={hide}
              >
                <rect x={cx - slot / 2} y={0} width={slot} height={height} fill="transparent" />
                <rect x={cx - bw / 2} y={y} width={bw} height={Math.max(h, 1.5)} rx={4} fill={color} />
                <text x={cx} y={pos ? y - 5 : y + h + 12} textAnchor="middle" fontSize={11} fontWeight={700} fill="var(--ink-2)" className="tnum">
                  {pos ? "+" : ""}
                  {d.value.toFixed(1)}%
                </text>
              </g>
            );
          })}
          {data.map((d, i) => (
            <text key={`l-${d.label}`} x={slot * i + slot / 2} y={height - 5} textAnchor="middle" fontSize={11} fill="var(--muted)">
              {d.label}
            </text>
          ))}
        </svg>
      )}
      <ChartTooltip tip={tip} />
    </div>
  );
}
