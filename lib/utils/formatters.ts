import { formatInTimeZone } from "date-fns-tz";

export const IST = "Asia/Kolkata";

// Market cap (in Crore) -> compact label: 21Cr, 12.0KCr, 11.8LCr.
export function formatMCapCr(cr: number): string {
  if (!isFinite(cr) || cr <= 0) return "—";
  if (cr >= 100000) return `${(cr / 100000).toFixed(1)}LCr`;
  if (cr >= 1000) return `${(cr / 1000).toFixed(1)}KCr`;
  if (cr >= 100) return `${cr.toFixed(0)}Cr`;
  return `${cr.toFixed(1)}Cr`;
}

export type McapSize = "L" | "M" | "S";

// L > 20000 Cr, M 5000-20000 Cr, S < 5000 Cr.
export function mcapSize(cr: number): McapSize {
  if (cr > 20000) return "L";
  if (cr >= 5000) return "M";
  return "S";
}

export function formatPct(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  const sign = v > 0 ? "+" : "";
  return `${sign}${v.toFixed(1)}%`;
}

export function formatLtp(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  return v.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// "28-May" style short date in IST.
export function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return formatInTimeZone(new Date(iso), IST, "dd-MMM");
  } catch {
    return "—";
  }
}

// Event date exactly as the previous tool renders it: "12-Jul-2027" (IST).
// Returns "TBD" when the date is missing.
export function formatEventDate(iso: string | null): string {
  if (!iso) return "TBD";
  try {
    return formatInTimeZone(new Date(iso), IST, "dd-MMM-yyyy");
  } catch {
    return "TBD";
  }
}

// Event time exactly as the previous tool renders it: "11.00 pm" (IST).
// Returns "TBD" when the source has no time component (date-only value).
export function formatEventTime(iso: string | null): string {
  if (!iso || iso.length <= 10) return "TBD";
  try {
    return formatInTimeZone(new Date(iso), IST, "h.mm aaa");
  } catch {
    return "TBD";
  }
}

// PE ratio: "29.8" or "—" when unavailable.
export function formatPe(v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return "—";
  return v.toFixed(1);
}

// "9:47 AM" style time in IST. Returns "—" when the source had no time component.
export function formatTime(iso: string | null): string {
  if (!iso) return "—";
  // Date-only inputs (no "T") have no meaningful time.
  if (iso.length <= 10) return "—";
  try {
    return formatInTimeZone(new Date(iso), IST, "h:mm a");
  } catch {
    return "—";
  }
}

// ISO date (yyyy-MM-dd) for summaries, in IST.
export function formatISODate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return formatInTimeZone(new Date(iso), IST, "yyyy-MM-dd");
  } catch {
    return "—";
  }
}

// Timestamp used in CSV filenames: yyyyMMddHHmm in IST.
export function csvTimestamp(d: Date = new Date()): string {
  return formatInTimeZone(d, IST, "yyyyMMddHHmm");
}

export function formatClock(d: Date = new Date()): string {
  return formatInTimeZone(d, IST, "EEEE, dd-MMM-yyyy • HH:mm:ss 'IST'");
}
