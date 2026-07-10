// Shared domain types for the Post-Concall Drift Dashboard.
// These are the app's internal models — upstream API shapes live in lib/api/*.

export type Exchange = "NSE" | "BSE" | "BOTH";

export type Quarter =
  | "Q1FY27"
  | "Q4FY26"
  | "Q3FY26"
  | "Q2FY26"
  | "Q1FY26";

export interface Symbol {
  ticker: string; // canonical (nse_code preferred)
  companyName: string;
  exchange: Exchange;
  nseCode: string | null;
  bseCode: string | null;
  sector: string;
  industry: string;
  mCap: number; // market cap in Rupees
  pe: number | null; // trailing price-to-earnings ratio
  ltp: number | null; // last traded price in Rupees
  fetchTimestamp: string; // ISO
}

export interface EarningsEvent {
  ticker: string;
  quarter: Quarter;
  earnDate: string | null; // ISO date (yyyy-MM-dd)
  concallDatetime: string | null; // ISO datetime
}

// One trading day's OHLC close, keyed by ISO date.
export interface PriceHistory {
  ticker: string;
  closes: Record<string, number>; // "yyyy-MM-dd" -> close
}

// Combined display model rendered in the table.
export interface Row {
  ticker: string;
  companyName: string;
  exchange: Exchange;
  nseCode: string | null;
  bseCode: string | null;
  sector: string;
  mCap: number;
  mCapCr: number; // MCap in Crore for display
  pe: number | null; // trailing price-to-earnings ratio
  ltp: number | null;
  quarter: Quarter;
  earnDate: string | null;
  concallDatetime: string | null;
  deltaEarn: number | null;
  deltaCall1D: number | null;
  deltaCall2D: number | null;
  deltaCall3D: number | null;
  baselinePrice: number | null;
  hasBaseline: boolean;
  isDebut: boolean;
}

export interface DriftResult {
  deltaEarn: number | null;
  deltaCall1D: number | null;
  deltaCall2D: number | null;
  deltaCall3D: number | null;
  baselinePrice: number | null;
  hasBaseline: boolean;
}

export type FeedState = "Fresh" | "Stale";

export interface FeedStatus {
  finedge: FeedState;
  earnings: FeedState;
  finedgeLastSuccess: string | null; // ISO
  earningsLastSuccess: string | null; // ISO
  finedgeAgeMin: number | null;
  earningsAgeMin: number | null;
  consecutiveFailures: { finedge: number; earnings: number };
  finedgeUnavailable: boolean;
  earningsUnavailable: boolean;
  usingMockData: boolean;
}

export type MarketState = "Open" | "Closed";

export interface StatusPayload {
  feed: FeedStatus;
  market: MarketState;
  serverTimeIST: string; // ISO
}

export interface EventsPayload {
  quarter: Quarter;
  rows: Row[];
  totalCount: number;
  generatedAt: string;
  // When the quarter has more reporting tickers than the hydration cap, only the
  // first `loaded` are fetched. `capped` flags that the view is a subset.
  hydration?: { loaded: number; totalTickers: number; capped: boolean };
  // True while sector + drift are still filling in the background; the client
  // polls until this is false.
  hydrating?: boolean;
}
