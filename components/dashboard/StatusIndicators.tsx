"use client";

import type { StatusPayload } from "@/lib/types";

function Dot({ ok }: { ok: boolean }) {
  return (
    <span className="relative flex h-1.5 w-1.5">
      {ok && (
        <span
          className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60"
          style={{ background: "var(--good)" }}
        />
      )}
      <span className="relative inline-flex h-1.5 w-1.5 rounded-full" style={{ background: ok ? "var(--good)" : "var(--muted)" }} />
    </span>
  );
}

function Chip({ ok, label, sub }: { ok: boolean; label: string; sub?: string }) {
  return (
    <span
      className="chip"
      style={{
        background: ok ? "var(--good-tint)" : "var(--surface-2)",
        color: ok ? "var(--good-strong)" : "var(--ink-2)",
        border: "1px solid var(--border)",
      }}
    >
      <Dot ok={ok} />
      {label}
      {sub ? <span className="font-normal opacity-70">{sub}</span> : null}
    </span>
  );
}

export function StatusIndicators({ status }: { status: StatusPayload | null }) {
  if (!status) return <span className="text-[11px] text-muted">syncing…</span>;
  const { feed, market } = status;
  const fresh = feed.finedge === "Fresh" && feed.earnings === "Fresh";
  const age = feed.finedge === "Stale" && feed.finedgeAgeMin != null ? `${feed.finedgeAgeMin}m` : undefined;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Chip ok={fresh} label={fresh ? "Live feed" : "Stale"} sub={age} />
      <Chip ok={market === "Open"} label={market === "Open" ? "Market open" : "Market closed"} />
      {feed.usingMockData ? (
        <span className="chip" style={{ background: "var(--surface-2)", color: "var(--muted)", border: "1px solid var(--border)" }}>
          Demo data
        </span>
      ) : null}
    </div>
  );
}
