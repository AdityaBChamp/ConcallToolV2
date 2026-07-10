"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Row } from "@/lib/types";
import { PageShell } from "@/components/shared/PageShell";
import { DebutBadge, McapBadge } from "@/components/shared/Badges";
import { formatEventDate, formatEventTime } from "@/lib/utils/formatters";

interface UpcomingPayload {
  rows: Row[];
  asOfIST: string;
}

export default function UpcomingPage() {
  const [data, setData] = useState<UpcomingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    fetch("/api/upcoming")
      .then((r) => r.json())
      .then((d: UpcomingPayload) => setData(d))
      .catch(() => setData({ rows: [], asOfIST: "" }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const rows = data?.rows ?? [];

  return (
    <PageShell title="Upcoming Concalls" subtitle={`Scheduled from today onward · ${rows.length} events`}>
      {loading ? (
        <p className="py-20 text-center text-sm text-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="py-20 text-center text-sm text-muted">No upcoming events scheduled.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={`${r.ticker}-${r.quarter}`} className="card flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
              <div className="min-w-[140px] flex-1">
                <div className="flex items-center">
                  <Link href={`/stock/${r.ticker}`} className="font-bold hover:underline">
                    {r.ticker}
                  </Link>
                  {r.isDebut ? <DebutBadge /> : null}
                </div>
                <div className="truncate text-xs text-muted">{r.companyName}</div>
              </div>
              <div className="hidden text-xs text-muted sm:block">{r.sector}</div>
              <div className="text-xs">
                <McapBadge cr={r.mCapCr} />
              </div>
              <div className="min-w-[110px] text-sm">
                <span className="tnum font-semibold">{formatEventDate(r.concallDatetime)}</span>
                <span className="ml-1 text-muted">{formatEventTime(r.concallDatetime)}</span>
                <div className="text-[10px] uppercase text-muted">{r.quarter}</div>
              </div>
              <Countdown target={r.concallDatetime} now={now} />
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}

function Countdown({ target, now }: { target: string | null; now: number }) {
  if (!target) return <span className="text-xs text-muted">—</span>;
  const diff = new Date(target).getTime() - now;
  if (diff <= 0) {
    return (
      <span className="chip" style={{ background: "var(--good-tint)", color: "var(--good-strong)" }}>
        Today / live
      </span>
    );
  }
  const sTot = Math.floor(diff / 1000);
  const d = Math.floor(sTot / 86400);
  const h = Math.floor((sTot % 86400) / 3600);
  const m = Math.floor((sTot % 3600) / 60);
  const sec = sTot % 60;
  return (
    <span className="tnum min-w-[132px] rounded-lg px-3 py-1.5 text-center text-xs font-bold" style={{ background: "var(--ink)", color: "var(--bg)" }}>
      {d > 0 ? `${d}d ` : ""}
      {String(h).padStart(2, "0")}:{String(m).padStart(2, "0")}:{String(sec).padStart(2, "0")}
    </span>
  );
}
