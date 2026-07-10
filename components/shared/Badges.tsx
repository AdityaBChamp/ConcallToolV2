import { formatMCapCr, mcapSize } from "@/lib/utils/formatters";

export function DebutBadge() {
  return (
    <span
      className="ml-1.5 inline-flex items-center rounded px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-wide"
      style={{ background: "var(--accent-tint)", color: "var(--accent-ink)" }}
      title="Newly listed / first-time reporter"
    >
      Debut
    </span>
  );
}

export function McapBadge({ cr }: { cr: number }) {
  const size = mcapSize(cr);
  const dot = size === "L" ? "var(--accent)" : size === "M" ? "#8b5cf6" : "var(--muted)";
  return (
    <span className="tnum inline-flex items-center gap-1.5">
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: dot }} title={`${size} cap`} />
      <span>{formatMCapCr(cr)}</span>
    </span>
  );
}
