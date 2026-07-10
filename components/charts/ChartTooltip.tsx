"use client";

import { useState, useCallback } from "react";

export interface TooltipState {
  x: number;
  y: number;
  content: React.ReactNode;
}

export function useChartTooltip() {
  const [tip, setTip] = useState<TooltipState | null>(null);
  const show = useCallback((x: number, y: number, content: React.ReactNode) => setTip({ x, y, content }), []);
  const hide = useCallback(() => setTip(null), []);
  return { tip, show, hide };
}

export function ChartTooltip({ tip }: { tip: TooltipState | null }) {
  if (!tip) return null;
  return (
    <div
      className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-lg border px-2.5 py-1.5 text-[11px] font-medium shadow-pop"
      style={{
        left: tip.x,
        top: tip.y - 8,
        background: "var(--surface)",
        borderColor: "var(--border-strong)",
        color: "var(--ink)",
        whiteSpace: "nowrap",
      }}
    >
      {tip.content}
    </div>
  );
}
