import { formatPct } from "@/lib/utils/formatters";

// Diverging financial encoding: gains green, losses red. Magnitude is carried by
// weight (and a tint pill for strong moves), never by a rainbow of hues.
export function DriftCell({ value, strong = true }: { value: number | null; strong?: boolean }) {
  if (value == null || Number.isNaN(value)) {
    return <span className="tnum text-muted">—</span>;
  }
  const a = Math.abs(value);
  const pos = value > 0;
  const color = pos ? "var(--good)" : value < 0 ? "var(--bad)" : "var(--muted)";
  const big = a > 15 && strong;
  return (
    <span
      className="tnum inline-block rounded px-1 font-semibold"
      style={{
        color: big ? "#fff" : color,
        background: big ? color : "transparent",
        fontWeight: a > 5 ? 700 : 600,
      }}
    >
      {formatPct(value)}
    </span>
  );
}
