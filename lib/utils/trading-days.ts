// Trading-day math over date-only strings ("yyyy-MM-dd").
// All dates are handled at UTC midnight so no local-timezone drift can occur;
// only the calendar date matters for trading-day windows.

function toUTC(iso: string): Date {
  // Accept "yyyy-MM-dd" or a full ISO datetime; keep only the date part.
  const datePart = iso.slice(0, 10);
  const [y, m, d] = datePart.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addUTCDays(d: Date, n: number): Date {
  const r = new Date(d.getTime());
  r.setUTCDate(r.getUTCDate() + n);
  return r;
}

export class TradingCalendar {
  private holidays: Set<string>;

  constructor(holidayISODates: string[] = []) {
    this.holidays = new Set(holidayISODates.map((h) => h.slice(0, 10)));
  }

  isWeekend(iso: string): boolean {
    const day = toUTC(iso).getUTCDay(); // 0 Sun, 6 Sat
    return day === 0 || day === 6;
  }

  isTradingDay(iso: string): boolean {
    const key = iso.slice(0, 10);
    return !this.isWeekend(key) && !this.holidays.has(key);
  }

  // Last trading day at or before the given date.
  lastTradingDayOnOrBefore(iso: string): string {
    let d = toUTC(iso);
    for (let i = 0; i < 30; i++) {
      const s = fmt(d);
      if (this.isTradingDay(s)) return s;
      d = addUTCDays(d, -1);
    }
    return fmt(toUTC(iso));
  }

  // First trading day at or after the given date.
  firstTradingDayOnOrAfter(iso: string): string {
    let d = toUTC(iso);
    for (let i = 0; i < 30; i++) {
      const s = fmt(d);
      if (this.isTradingDay(s)) return s;
      d = addUTCDays(d, 1);
    }
    return fmt(toUTC(iso));
  }

  // Last trading day strictly before the given date.
  lastTradingDayBefore(iso: string): string {
    return this.lastTradingDayOnOrBefore(fmt(addUTCDays(toUTC(iso), -1)));
  }

  // The next `count` trading days strictly after `iso` (ascending).
  nextTradingDays(iso: string, count: number): string[] {
    const out: string[] = [];
    let d = addUTCDays(toUTC(iso), 1);
    let guard = 0;
    while (out.length < count && guard < 60) {
      const s = fmt(d);
      if (this.isTradingDay(s)) out.push(s);
      d = addUTCDays(d, 1);
      guard++;
    }
    return out;
  }
}

// Parse Finedge holiday "trading_date" like "26-Jan-2024" into "2024-01-26".
const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

export function parseFinedgeHolidayDate(raw: string): string | null {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(raw.trim());
  if (!m) {
    // Already ISO?
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
    return null;
  }
  const mm = MONTHS[m[2].toLowerCase()];
  if (!mm) return null;
  return `${m[3]}-${mm}-${m[1].padStart(2, "0")}`;
}
