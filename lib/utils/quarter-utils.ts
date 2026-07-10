import type { Quarter } from "@/lib/types";

export interface ParsedQuarter {
  q: 1 | 2 | 3 | 4;
  fy: number; // full year the fiscal year ends in, e.g. 27 -> 2027
}

// Default quarter and the ordered set of selectable quarters (Q1FY27 + 4 preceding).
export const DEFAULT_QUARTER: Quarter = "Q1FY27";

// A stock is a DEBUT if it has no earnings/concall in the last 2 years (8 quarters)
// preceding the selected quarter.
export const DEBUT_LOOKBACK_QUARTERS = 8;

export const SELECTABLE_QUARTERS: Quarter[] = [
  "Q1FY27",
  "Q4FY26",
  "Q3FY26",
  "Q2FY26",
  "Q1FY26",
];

export function parseQuarter(q: string): ParsedQuarter {
  const m = /^Q([1-4])FY(\d{2})$/.exec(q.trim().toUpperCase());
  if (!m) throw new Error(`Invalid quarter string: ${q}`);
  return { q: Number(m[1]) as 1 | 2 | 3 | 4, fy: Number(m[2]) };
}

export function formatQuarter(p: ParsedQuarter): Quarter {
  return `Q${p.q}FY${String(p.fy).padStart(2, "0")}` as Quarter;
}

// The fiscal quarter immediately preceding the given one.
// Q1 of FYn is preceded by Q4 of FY(n-1).
export function decrementQuarter(p: ParsedQuarter): ParsedQuarter {
  if (p.q === 1) return { q: 4, fy: p.fy - 1 };
  return { q: (p.q - 1) as 1 | 2 | 3 | 4, fy: p.fy };
}

// The `count` fiscal quarters immediately preceding `q` (most recent first).
export function getPrecedingQuarters(q: Quarter, count: number): Quarter[] {
  const out: Quarter[] = [];
  let cur = parseQuarter(q);
  for (let i = 0; i < count; i++) {
    cur = decrementQuarter(cur);
    out.push(formatQuarter(cur));
  }
  return out;
}

// Map an earnings-result announcement date to the fiscal quarter it reports on.
// Indian earnings season: Q1 (Apr-Jun) is announced Jul-Sep, Q2 (Jul-Sep) Oct-Dec,
// Q3 (Oct-Dec) Jan-Mar, Q4 (Jan-Mar) Apr-Jun.
export function quarterFromResultDate(isoDate: string): Quarter {
  const d = new Date(isoDate);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1; // 1-12
  let q: 1 | 2 | 3 | 4;
  let fyEndYear: number; // 4-digit year the FY ends in
  if (m >= 7 && m <= 9) {
    q = 1;
    fyEndYear = y + 1;
  } else if (m >= 10 && m <= 12) {
    q = 2;
    fyEndYear = y + 1;
  } else if (m >= 1 && m <= 3) {
    q = 3;
    fyEndYear = y;
  } else {
    // Apr-Jun
    q = 4;
    fyEndYear = y;
  }
  return `Q${q}FY${String(fyEndYear % 100).padStart(2, "0")}` as Quarter;
}
