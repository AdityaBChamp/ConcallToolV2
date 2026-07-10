import { formatInTimeZone } from "date-fns-tz";
import type { Row, Quarter } from "@/lib/types";
import { IST } from "@/lib/utils/formatters";

export type DateRangeType =
  | "ALL"
  | "Yesterday"
  | "Today"
  | "Tomorrow"
  | "Next7Days"
  | "Last7Days"
  | "Custom";

export type Movement = "ALL" | "TOP_GAINERS" | "TOP_LOSERS";
export type DebutFilter = "Include" | "Exclude" | "Only";

export interface FilterState {
  quarter: Quarter;
  dateRange: DateRangeType;
  customStart: string | null; // yyyy-MM-dd
  customEnd: string | null;
  movement: Movement;
  sector: string | null; // null = All sectors
  mcapMin: number | null; // Cr
  mcapMax: number | null; // Cr
  debut: DebutFilter;
  search: string;
}

export type SortColumn =
  | "ticker"
  | "companyName"
  | "sector"
  | "mCapCr"
  | "pe"
  | "ltp"
  | "earnDate"
  | "concallDatetime"
  | "deltaEarn"
  | "deltaCall1D"
  | "deltaCall2D"
  | "deltaCall3D";

export interface SortConfig {
  column: SortColumn | null;
  direction: "asc" | "desc";
}

export function todayIST(): string {
  return formatInTimeZone(new Date(), IST, "yyyy-MM-dd");
}

function istDate(iso: string | null): string | null {
  if (!iso) return null;
  try {
    return formatInTimeZone(new Date(iso), IST, "yyyy-MM-dd");
  } catch {
    return null;
  }
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

function inDateRange(row: Row, f: FilterState, today: string): boolean {
  if (f.dateRange === "ALL") return true;
  const d = istDate(row.concallDatetime);
  if (!d) return false;
  switch (f.dateRange) {
    case "Today":
      return d === today;
    case "Tomorrow":
      return d === addDays(today, 1);
    case "Yesterday":
      return d === addDays(today, -1);
    case "Next7Days":
      return d >= today && d <= addDays(today, 7);
    case "Last7Days":
      return d >= addDays(today, -7) && d <= today;
    case "Custom": {
      let start = f.customStart;
      let end = f.customEnd;
      if (!start || !end) return true;
      if (start > end) [start, end] = [end, start];
      return d >= start && d <= end;
    }
    default:
      return true;
  }
}

export function applyFilters(rows: Row[], f: FilterState): Row[] {
  const today = todayIST();
  let min = f.mcapMin;
  let max = f.mcapMax;
  if (min != null && max != null && min > max) [min, max] = [max, min];
  const query = f.search.trim().toLowerCase();

  return rows.filter((r) => {
    if (!inDateRange(r, f, today)) return false;
    if (f.sector && r.sector !== f.sector) return false;
    if (min != null && r.mCapCr < min) return false;
    if (max != null && r.mCapCr > max) return false;
    if (f.debut === "Exclude" && r.isDebut) return false;
    if (f.debut === "Only" && !r.isDebut) return false;
    if (f.movement === "TOP_GAINERS" && !(r.deltaCall1D != null && r.deltaCall1D > 0)) return false;
    if (f.movement === "TOP_LOSERS" && !(r.deltaCall1D != null && r.deltaCall1D < 0)) return false;
    if (query) {
      const hay = `${r.ticker} ${r.companyName}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

function sortValue(r: Row, col: SortColumn): number | string | null {
  switch (col) {
    case "ticker":
      return r.ticker;
    case "companyName":
      return r.companyName;
    case "sector":
      return r.sector;
    case "mCapCr":
      return r.mCapCr;
    case "pe":
      return r.pe;
    case "ltp":
      return r.ltp;
    case "earnDate":
      return r.earnDate;
    case "concallDatetime":
      return r.concallDatetime;
    case "deltaEarn":
      return r.deltaEarn;
    case "deltaCall1D":
      return r.deltaCall1D;
    case "deltaCall2D":
      return r.deltaCall2D;
    case "deltaCall3D":
      return r.deltaCall3D;
  }
}

function compare(a: number | string | null, b: number | string | null, dir: "asc" | "desc"): number {
  // Nulls always last regardless of direction.
  const an = a == null || a === "";
  const bn = b == null || b === "";
  if (an && bn) return 0;
  if (an) return 1;
  if (bn) return -1;
  let c: number;
  if (typeof a === "number" && typeof b === "number") c = a - b;
  else c = String(a).localeCompare(String(b));
  return dir === "asc" ? c : -c;
}

export function applySortAndMovement(rows: Row[], sort: SortConfig, movement: Movement): Row[] {
  const out = [...rows];
  if (sort.column) {
    out.sort((a, b) => compare(sortValue(a, sort.column!), sortValue(b, sort.column!), sort.direction));
    return out;
  }
  if (movement === "TOP_GAINERS") {
    out.sort((a, b) => compare(a.deltaCall1D, b.deltaCall1D, "desc"));
    return out;
  }
  if (movement === "TOP_LOSERS") {
    out.sort((a, b) => compare(a.deltaCall1D, b.deltaCall1D, "asc"));
    return out;
  }
  // Default: concall ascending (nulls last).
  out.sort((a, b) => compare(a.concallDatetime, b.concallDatetime, "asc"));
  return out;
}

export const DEFAULT_FILTERS = (quarter: Quarter): FilterState => ({
  quarter,
  dateRange: "ALL",
  customStart: null,
  customEnd: null,
  movement: "ALL",
  sector: null,
  mcapMin: null,
  mcapMax: null,
  debut: "Include",
  search: "",
});
