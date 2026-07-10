"use client";

import { useState } from "react";
import { ChartTooltip, useChartTooltip } from "./ChartTooltip";
import { useElementWidth } from "@/hooks/useElementWidth";

export interface PricePoint {
  date: string; // yyyy-MM-dd
  close: number;
}

// Line + area price chart with a crosshair tooltip. Optional marker at the concall
// date so users see the drift window in context.
export function PriceLine({
  points,
  height = 200,
  markerDate,
}: {
  points: PricePoint[];
  height?: number;
  markerDate?: string | null;
}) {
  const { ref, width } = useElementWidth();
  const { tip, show, hide } = useChartTooltip();
  const [hoverX, setHoverX] = useState<number | null>(null);

  if (points.length < 2) return <p className="py-6 text-center text-xs text-muted">Not enough price history</p>;

  const W = width || 640;
  const padT = 10;
  const padB = 20;
  const plotH = height - padT - padB;
  const closes = points.map((p) => p.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const up = closes[closes.length - 1] >= closes[0];
  const color = up ? "var(--good)" : "var(--bad)";

  const xAt = (i: number) => (i / (points.length - 1)) * W;
  const yAt = (v: number) => padT + (1 - (v - min) / span) * plotH;

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(p.close).toFixed(1)}`).join(" ");
  const area = `${line} L${W},${padT + plotH} L0,${padT + plotH} Z`;

  const markerIdx = markerDate ? points.findIndex((p) => p.date >= markerDate) : -1;

  const onMove = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const i = Math.max(0, Math.min(points.length - 1, Math.round((x / W) * (points.length - 1))));
    setHoverX(xAt(i));
    show(xAt(i), yAt(points[i].close), (
      <span>
        <b className="tnum">₹{points[i].close.toLocaleString("en-IN")}</b> · {points[i].date}
      </span>
    ));
  };

  return (
    <div ref={ref} className="relative w-full">
      {width > 0 && (
        <svg width={W} height={height} role="img" onMouseMove={onMove} onMouseLeave={() => { setHoverX(null); hide(); }}>
          <defs>
            <linearGradient id="pl-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.18} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={area} fill="url(#pl-fill)" />
          <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {markerIdx >= 0 && (
            <line x1={xAt(markerIdx)} x2={xAt(markerIdx)} y1={padT} y2={padT + plotH} stroke="var(--accent)" strokeWidth={1} strokeDasharray="4 3" />
          )}
          {hoverX != null && (
            <line x1={hoverX} x2={hoverX} y1={padT} y2={padT + plotH} stroke="var(--muted)" strokeWidth={1} />
          )}
          <text x={0} y={height - 5} fontSize={10} fill="var(--muted)">{points[0].date}</text>
          <text x={W} y={height - 5} fontSize={10} fill="var(--muted)" textAnchor="end">{points[points.length - 1].date}</text>
        </svg>
      )}
      <ChartTooltip tip={tip} />
    </div>
  );
}
