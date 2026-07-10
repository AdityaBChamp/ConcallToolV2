// Typed client for the Finedge API (https://data.finedgeapi.com).
// Auth: every GET requires ?token={API_KEY}. Contracts match the swagger at
// https://data.finedgeapi.com/swagger/doc.json.

import { metrics, label } from "@/lib/api/metrics";
import { schedule, penalize } from "@/lib/api/limiter";

const BASE = process.env.FINEDGE_BASE_URL || "https://data.finedgeapi.com";
const KEY = process.env.FINEDGE_API_KEY || "";

export function hasFinedgeKey(): boolean {
  return KEY.trim().length > 0;
}

// ---- Upstream response shapes (as returned by Finedge) ----

export interface FinedgeStock {
  symbol: string;
  nse_code: string;
  bse_code: string;
  name: string;
  consolidated_ind?: boolean;
}

export interface FinedgeCompanyProfile {
  symbol: string;
  nse_code: string;
  bse_code: string;
  name: string;
  sector: string;
  industry: string;
  macro_sector: string;
  sub_industry: string;
  market_cap: number; // in Crore
  description: string;
  website: string;
}

export interface FinedgePriceRow {
  quote_date: string; // yyyy-MM-dd
  open_price: number;
  high_price: number;
  low_price: number;
  close_price: number;
  volume: number;
}

export interface FinedgeHistoricalQuote {
  symbol: string;
  price: FinedgePriceRow[];
}

export interface FinedgeResultsCalendarRow {
  symbol: string;
  company_name: string;
  expected_result_date: string; // yyyy-MM-dd
}

export interface FinedgeHoliday {
  trading_date: string; // e.g. "26-Jan-2024"
  description: string;
  week_day: string;
}

// One day's valuation ratios (from /api/v1/daily-price-ratios/{symbol}).
export interface FinedgePriceRatio {
  quote_date: string; // yyyy-MM-dd
  pe: number;
  pb: number;
  ps: number;
  pfcf: number;
  ptb: number;
}

export interface FinedgeHistoricalPriceRatios {
  symbol: string;
  price_ratios: FinedgePriceRatio[];
}

// GET /api/v1/quote?symbol=A&symbol=B (max 100) -> { A: {...}, B: {...} }
export interface FinedgeQuote {
  current_price: number;
  market_cap: number; // in Crore
  change: string;
  high_price: number;
  low_price: number;
  open_price: number;
  volume: number;
  tradetime: string;
}

class FinedgeError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "FinedgeError";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Retry transient failures (429 rate-limit, 5xx overload, network/timeout) with
// exponential backoff + jitter. The API returns 503 under concurrent load.
const MAX_RETRIES = 4;

type ParamVal = string | number | string[] | undefined;

async function get<T>(path: string, params: Record<string, ParamVal> = {}): Promise<T> {
  if (!KEY) throw new FinedgeError(401, "FINEDGE_API_KEY not configured");
  const ep = label(path);
  const started = Date.now();
  metrics.call(ep);
  const url = new URL(`${BASE}${path}`);
  url.searchParams.set("token", KEY);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) for (const item of v) url.searchParams.append(k, item);
    else url.searchParams.set(k, String(v));
  }

  let lastErr: Error = new FinedgeError(0, `Finedge ${path} failed`);
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      metrics.attempt(ep);
      // Every outbound request passes the global token bucket + concurrency gate.
      const res = await schedule(() =>
        fetch(url.toString(), {
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: AbortSignal.timeout(25000),
        })
      );
      if (res.status === 429 || res.status >= 500) {
        penalize(1);
        lastErr = new FinedgeError(res.status, `Finedge ${path} -> ${res.status} (transient)`);
      } else if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new FinedgeError(res.status, `Finedge ${path} -> ${res.status} ${body.slice(0, 120)}`);
      } else {
        const data = (await res.json()) as T;
        // Finedge signals rate-limiting as HTTP 200 with a body of
        // {"error":"too many requests"} (not a 429). Treat any such error object
        // as transient so the backoff below retries it instead of silently
        // dropping the data.
        const errObj = data as { error?: unknown };
        if (data && typeof data === "object" && !Array.isArray(data) && typeof errObj.error === "string") {
          // Soft rate-limit (HTTP 200 + error body): drain the bucket so the whole
          // process backs off, not just this one call.
          penalize(1);
          lastErr = new FinedgeError(429, `Finedge ${path} -> ${errObj.error} (transient)`);
        } else {
          metrics.bytes(ep, Number(res.headers.get("content-length")) || 0);
          metrics.ms(ep, Date.now() - started);
          return data;
        }
      }
    } catch (e) {
      // FinedgeError with a client status (4xx) is non-retryable -> rethrow.
      if (e instanceof FinedgeError && e.status >= 400 && e.status < 500 && e.status !== 429) {
        metrics.error(ep);
        metrics.ms(ep, Date.now() - started);
        throw e;
      }
      lastErr = e as Error;
    }
    if (attempt < MAX_RETRIES) {
      const backoff = 400 * 2 ** attempt + Math.floor(Math.random() * 300);
      await sleep(backoff);
    }
  }
  metrics.error(ep);
  metrics.ms(ep, Date.now() - started);
  throw lastErr;
}

export const finedge = {
  stockSymbols: () => get<FinedgeStock[]>("/api/v1/stock-symbols"),

  companyProfile: (symbol: string) =>
    get<FinedgeCompanyProfile>(`/api/v1/company-profile/${encodeURIComponent(symbol)}`),

  dailyQuotes: (symbol: string, from?: number, to?: number) =>
    get<FinedgeHistoricalQuote>(`/api/v1/daily-quotes/${encodeURIComponent(symbol)}`, { from, to }),

  resultsCalendar: (fromDate: string, toDate: string) =>
    get<FinedgeResultsCalendarRow[]>("/api/v1/results-calendar", {
      from_date: fromDate,
      to_date: toDate,
    }),

  holidaysCalendar: () => get<FinedgeHoliday[]>("/api/v1/holidays-calendar"),

  // Bulk current quote (market cap + LTP) for up to 100 symbols in one call.
  quotes: (symbols: string[]) =>
    get<Record<string, FinedgeQuote>>("/api/v1/quote", { symbol: symbols }),

  // Recent IPOs (range must be within ~1 year). Used to flag debut listings.
  ipoCalendar: (fromDate: string, toDate: string) =>
    get<{ data: FinedgeIPO[] }>("/api/v1/ipo-calendar", { from_date: fromDate, to_date: toDate }),

  // Daily valuation ratios (PE, PB, ...). statement_type: "c" consolidated / "s" standalone.
  dailyPriceRatios: (symbol: string, statementType: "c" | "s" = "c", from?: number, to?: number) =>
    get<FinedgeHistoricalPriceRatios>(`/api/v1/daily-price-ratios/${encodeURIComponent(symbol)}`, {
      statement_type: statementType,
      from,
      to,
    }),

  // Corporate announcements (results, con-call intimations, ...) with real timestamps.
  corpAnnouncements: (symbol: string, fromDate: string, toDate: string) =>
    get<FinedgeCorpAnnouncement[]>("/api/v1/corp-announcements", {
      symbol,
      from_date: fromDate,
      to_date: toDate,
    }),
};

export interface FinedgeIPO {
  symbol: string;
  company_name: string;
  exchange: string;
  ipo_status: string; // e.g. "Listed", "Live"
  start_date: string;
  end_date: string;
}

// One exchange filing from /api/v1/corp-announcements. `announcement_date` carries
// a real date + time (IST), e.g. "2026-07-09 15:52:23".
export interface FinedgeCorpAnnouncement {
  stock_symbol: string;
  nse_code: string;
  bse_code: string;
  category: string;
  sub_category: string;
  description: string;
  announcement_date: string; // "yyyy-MM-dd HH:mm:ss" (IST)
  timestamp_unix: number;
  pdf_file_link: string;
}

export { FinedgeError };
