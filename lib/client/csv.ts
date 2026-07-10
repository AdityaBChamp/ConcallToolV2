import type { Row } from "@/lib/types";
import { csvTimestamp } from "@/lib/utils/formatters";

const HEADERS = [
  "Ticker",
  "Company",
  "Sector",
  "MCap_Cr",
  "PE",
  "LTP",
  "Earn_Date",
  "Concall_Datetime",
  "Delta_Earn_Pct",
  "Delta_Call_1D_Pct",
  "Delta_Call_2D_Pct",
  "Delta_Call_3D_Pct",
  "Debut_Flag",
];

function esc(v: unknown): string {
  if (v == null) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function num(v: number | null): string {
  return v == null ? "" : v.toFixed(2);
}

export function buildCsv(rows: Row[]): string {
  const lines = [HEADERS.join(",")];
  for (const r of rows) {
    lines.push(
      [
        esc(r.ticker),
        esc(r.companyName),
        esc(r.sector),
        num(r.mCapCr),
        num(r.pe),
        num(r.ltp),
        esc(r.earnDate ?? ""),
        esc(r.concallDatetime ?? ""),
        num(r.deltaEarn),
        num(r.deltaCall1D),
        num(r.deltaCall2D),
        num(r.deltaCall3D),
        r.isDebut ? "TRUE" : "FALSE",
      ].join(",")
    );
  }
  return lines.join("\n");
}

// Returns false (and does nothing) when there are no rows to export.
export function downloadCsv(rows: Row[], quarter: string): boolean {
  if (rows.length === 0) return false;
  const csv = buildCsv(rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pcd-${quarter}-${csvTimestamp()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}
