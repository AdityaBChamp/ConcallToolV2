// In-memory data store (singleton, survives dev hot-reloads via globalThis).
//
// Caching strategy (per the project spec) — each data category has its own TTL:
//   Symbols + Profiles + MCap : 24h
//   Earnings calendar (events): 1h
//   Historical prices         : 24h (lazy, on-demand per symbol)
//   LTP                       : 1min
//   Holidays                  : 7d
//   Drift                     : recomputed per request from cached prices
//
// When FINEDGE_API_KEY is set it ingests live from Finedge + Internal Prices,
// otherwise it serves a deterministic mock dataset. Because a full earnings
// season can have thousands of reporting tickers, profiles/prices are hydrated
// lazily for the *selected* quarter only, capped at FINEDGE_MAX_SYMBOLS.

import type {
  EarningsEvent,
  EventsPayload,
  FeedStatus,
  PriceHistory,
  Quarter,
  Row,
  StatusPayload,
  Symbol,
} from "@/lib/types";
import {
  SELECTABLE_QUARTERS,
  DEFAULT_QUARTER,
  getPrecedingQuarters,
  quarterFromResultDate,
  DEBUT_LOOKBACK_QUARTERS,
} from "@/lib/utils/quarter-utils";
import { TradingCalendar, parseFinedgeHolidayDate } from "@/lib/utils/trading-days";
import { calculateDrift, isDebut } from "@/lib/utils/drift-calculator";
import { marketStatus } from "@/lib/utils/market-status";
import { formatInTimeZone } from "date-fns-tz";
import { IST } from "@/lib/utils/formatters";
import { finedge, hasFinedgeKey, FinedgeError, type FinedgeQuote, type FinedgeCorpAnnouncement } from "@/lib/api/finedge";
import { fetchConcallDatetimeFromPdf, PARSER_VERSION } from "@/lib/utils/concall-pdf";
import { fetchAllLtp } from "@/lib/api/internal-prices";
import { announcementWindow, buildMockDataset } from "@/lib/data/mock";
import { snapshot as metricsSnapshot } from "@/lib/api/metrics";
import * as db from "@/lib/data/db";
import type { EventTimes, QuarterHydration, SymbolEntry, UniverseEntry } from "@/lib/data/db";

// ---------- Cache TTLs (env-overridable, defaults from spec) ----------
// TTLs are tiered by how fast each field group actually changes, not by which
// endpoint happens to serve it. A company's sector does not change daily; its
// PE does. Lumping them under one 24h TTL made us re-fetch 250 profiles a day
// for nothing.
const ms = (env: string, def: number) => Number(process.env[env]) || def;
const TTL = {
  symbols: ms("CACHE_TTL_SYMBOLS_MS", 24 * 3600_000), // universe/debut lists
  profile: ms("CACHE_TTL_PROFILE_MS", 30 * 24 * 3600_000), // name, sector, industry, codes
  quote: ms("CACHE_TTL_QUOTE_MS", 24 * 3600_000), // market cap (+ quote LTP)
  earnings: ms("CACHE_TTL_EARNINGS_MS", 3600_000),
  prices: ms("CACHE_TTL_PRICES_MS", 24 * 3600_000),
  ltp: ms("CACHE_TTL_LTP_MS", 60_000),
  holidays: ms("CACHE_TTL_HOLIDAYS_MS", 7 * 24 * 3600_000),
  quarter: ms("CACHE_TTL_SYMBOLS_MS", 24 * 3600_000),
};
// PE is keyed by trading date rather than an age: it only moves on a new close.
const istToday = (): string => formatInTimeZone(new Date(), IST, "yyyy-MM-dd");
// ---------- Process role: separates ingestion from serving ----------
// "web"    — request path is pure SQLite. Every ensure* below returns whatever
//            the DB holds and never calls upstream. This is a guarantee, not an
//            optimisation: no future code path can make a user request trigger a
//            fetch, because the fetch simply isn't reachable.
// "ingest" — owns the whole API budget; hydrates on a schedule / on demand.
// "all"    — both (the historical behaviour, and the dev default).
const ROLE = (process.env.PCD_ROLE || "all").toLowerCase();
const SERVE_ONLY = ROLE === "web";
export const role = (): string => ROLE;

const MAX_SYMBOLS = Number(process.env.FINEDGE_MAX_SYMBOLS) || 60;
// Parse the intimation PDF for the exact concall slot only for the top-N stocks
// by market cap (each PDF is a ~300KB download + parse). The rest use the
// intimation filing time / date. Set to 0 to disable PDF parsing entirely.
const CONCALL_PDF_TOP_N = Number(process.env.CONCALL_PDF_TOP_N ?? 40);

interface Slice<T> {
  data: T;
  at: number;
}

interface StoreState {
  usingMock: boolean;
  holidays: Slice<string[]> | null;
  events: Slice<EarningsEvent[]> | null; // accumulated across fetched quarters
  eventQuarters: Map<Quarter, number>; // per-quarter fetch timestamp
  debutSet: Slice<Set<string>> | null; // symbols that IPO'd in the last ~year
  universe: Slice<Map<string, UniverseEntry>> | null; // all symbols (name/codes)
  ltp: Slice<Map<string, number>> | null;
  symbols: Map<string, SymbolEntry>;
  histories: Map<string, Slice<PriceHistory>>;
  eventTimes: Map<string, EventTimes>; // key: `${ticker}|${quarter}`
  quarters: Map<Quarter, QuarterHydration>;
  mockBuilt: boolean;
  // in-flight de-dupe
  inflight: {
    holidays: Promise<string[]> | null;
    quarterEvents: Map<Quarter, Promise<EarningsEvent[]>>;
    debutSet: Promise<Set<string>> | null;
    universe: Promise<Map<string, UniverseEntry>> | null;
    ltp: Promise<Map<string, number>> | null;
    profiles: Map<string, Promise<void>>;
    histories: Map<string, Promise<void>>;
    eventTimes: Map<string, Promise<void>>;
    quarters: Map<Quarter, Promise<void>>;
    deep: Map<Quarter, Promise<void>>;
    liveColumns: Map<Quarter, Promise<void>>;
  };
  finedgeLastSuccess: number | null;
  earningsLastSuccess: number | null;
  consecutiveFailures: { finedge: number; earnings: number };
  diskTried: boolean;
  prewarmed: boolean;
  loadedAt: number; // when the in-memory maps were last filled from SQLite
}

const REFRESH_MS = 5 * 60 * 1000; // feed-freshness window basis

const g = globalThis as unknown as { __pcdStore?: StoreState };
const state: StoreState =
  g.__pcdStore ??
  (g.__pcdStore = {
    usingMock: false,
    holidays: null,
    events: null,
    eventQuarters: new Map(),
    debutSet: null,
    universe: null,
    ltp: null,
    symbols: new Map(),
    histories: new Map(),
    eventTimes: new Map(),
    quarters: new Map(),
    mockBuilt: false,
    inflight: { holidays: null, quarterEvents: new Map(), debutSet: null, universe: null, ltp: null, profiles: new Map(), histories: new Map(), eventTimes: new Map(), quarters: new Map(), deep: new Map(), liveColumns: new Map() },
    finedgeLastSuccess: null,
    earningsLastSuccess: null,
    consecutiveFailures: { finedge: 0, earnings: 0 },
    diskTried: false,
    prewarmed: false,
    loadedAt: 0,
  });

// A store carried over from a hot-reload predates fields added since; backfill.
state.inflight.liveColumns ??= new Map();

const fresh = <T>(s: Slice<T> | null, ttl: number): boolean => !!s && Date.now() - s.at < ttl;

// A quarter is "settled" once its whole announcement window is in the past: no
// further companies can report into it, so its events, drift and concall times
// are historical fact. Never re-fetch them — this is where the DB earns its
// keep, since the old JSON cache expired settled quarters every 24h.
function isSettledQuarter(q: Quarter): boolean {
  return announcementWindow(q).to < formatInTimeZone(new Date(), IST, "yyyy-MM-dd");
}

// TTL for a quarter's data: infinite once settled, otherwise the normal window.
const quarterTtl = (q: Quarter, ttl: number): number => (isSettledQuarter(q) ? Infinity : ttl);

// A row's drift is FINAL once the third trading day after the concall baseline
// has printed a close. Past closes are immutable, so no later fetch can change
// deltaCall1D/2D/3D. Refetching that ticker's history buys nothing.
//
// Deliberately keyed on deltaCall3D, not deltaEarn: deltaEarn depends only on
// closes at or before the earnings date, so if it is still null the data simply
// doesn't exist upstream and newer prices will never supply it — gating on it
// would refetch such tickers forever.
function isDriftFinal(ev: EarningsEvent, history: PriceHistory | undefined): boolean {
  if (!history) return false;
  const d = calculateDrift(ev, history);
  return d.hasBaseline && d.deltaCall3D != null;
}

function extendedQuarters(): Quarter[] {
  const oldest = SELECTABLE_QUARTERS[SELECTABLE_QUARTERS.length - 1];
  return [...SELECTABLE_QUARTERS, ...getPrecedingQuarters(oldest, DEBUT_LOOKBACK_QUARTERS)];
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function latestClose(h: PriceHistory | undefined): number | null {
  if (!h) return null;
  const days = Object.keys(h.closes).sort();
  return days.length ? h.closes[days[days.length - 1]] : null;
}

// ---------- Mock: build once, fill all caches ----------
function ensureMock(): void {
  state.usingMock = true;
  if (state.mockBuilt) return;
  const ds = buildMockDataset(extendedQuarters());
  const now = Date.now();
  state.holidays = { data: ds.holidays, at: now };
  state.events = { data: ds.events, at: now };
  const ltp = new Map<string, number>();
  for (const s of ds.symbols) {
    state.symbols.set(s.ticker, { data: { ...s }, profileAt: now, quoteAt: now, peDate: istToday() });
  }
  for (const h of Object.values(ds.histories)) {
    state.histories.set(h.ticker, { data: h, at: now });
    const lc = latestClose(h);
    if (lc != null) ltp.set(h.ticker, lc);
  }
  state.ltp = { data: ltp, at: now };
  for (const q of SELECTABLE_QUARTERS) {
    const chosen = new Set(ds.events.filter((e) => e.quarter === q).map((e) => e.ticker));
    state.quarters.set(q, { at: now, loaded: chosen.size, total: chosen.size, capped: false, chosen, deepDone: true });
  }
  state.mockBuilt = true;
  state.finedgeLastSuccess = now;
  state.earningsLastSuccess = now;
  state.consecutiveFailures = { finedge: 0, earnings: 0 };
}

// ---------- Holidays (7d) ----------
async function ensureHolidays(): Promise<string[]> {
  if (state.usingMock) {
    ensureMock();
    return state.holidays!.data;
  }
  if (SERVE_ONLY) return state.holidays?.data ?? [];
  if (fresh(state.holidays, TTL.holidays)) return state.holidays!.data;
  if (state.inflight.holidays) return state.inflight.holidays;
  state.inflight.holidays = (async () => {
    try {
      const raw = await finedge.holidaysCalendar();
      const list = raw.map((h) => parseFinedgeHolidayDate(h.trading_date)).filter((x): x is string => !!x);
      state.holidays = { data: list, at: Date.now() };
      return list;
    } catch {
      const list = state.holidays?.data ?? [];
      state.holidays = { data: list, at: Date.now() };
      return list;
    } finally {
      state.inflight.holidays = null;
    }
  })();
  return state.inflight.holidays;
}

// All events currently loaded (union across fetched quarters).
function allEvents(): EarningsEvent[] {
  return state.events?.data ?? [];
}

// ---------- Earnings events, fetched PER QUARTER (1h) ----------
// The big annual-season results-calendar windows take ~30s each, so we fetch only
// the quarter the user is looking at, and accumulate into state.events.
async function ensureQuarterEvents(quarter: Quarter): Promise<EarningsEvent[]> {
  if (state.usingMock) {
    ensureMock();
    return allEvents().filter((e) => e.quarter === quarter);
  }
  if (SERVE_ONLY) return allEvents().filter((e) => e.quarter === quarter);
  const at = state.eventQuarters.get(quarter);
  if (at != null && Date.now() - at < quarterTtl(quarter, TTL.earnings)) return allEvents().filter((e) => e.quarter === quarter);
  const inflight = state.inflight.quarterEvents.get(quarter);
  if (inflight) return inflight;

  const p = (async () => {
    const w = announcementWindow(quarter);
    try {
      const rows = await finedge.resultsCalendar(w.from, w.to);
      const seen = new Set<string>();
      const evs: EarningsEvent[] = [];
      for (const r of rows) {
        if (!r.symbol || !r.expected_result_date || seen.has(r.symbol)) continue;
        seen.add(r.symbol);
        evs.push({
          ticker: r.symbol.toUpperCase(),
          quarter,
          earnDate: r.expected_result_date.slice(0, 10),
          concallDatetime: r.expected_result_date.slice(0, 10), // no concall time upstream
        });
      }
      // Replace this quarter's events in the accumulated array.
      const others = allEvents().filter((e) => e.quarter !== quarter);
      state.events = { data: [...others, ...evs], at: Date.now() };
      state.eventQuarters.set(quarter, Date.now());
      state.earningsLastSuccess = Date.now();
      state.consecutiveFailures.earnings = 0;
      return evs;
    } catch {
      state.consecutiveFailures.earnings++;
      return allEvents().filter((e) => e.quarter === quarter);
    } finally {
      state.inflight.quarterEvents.delete(quarter);
    }
  })();
  state.inflight.quarterEvents.set(quarter, p);
  return p;
}

// ---------- Debut set: recent IPOs (24h) ----------
// results-calendar is an "expected results" feed with no history, so it can't
// tell whether a stock reported before. Instead we flag debuts by recent IPO
// listing (the last ~1 year, the max the endpoint allows) plus, for stocks we
// have prices for, a short price history (< ~2 years old).
async function ensureDebutSet(): Promise<Set<string>> {
  if (state.usingMock) {
    ensureMock();
    return new Set();
  }
  if (SERVE_ONLY) return state.debutSet?.data ?? new Set();
  if (fresh(state.debutSet, TTL.symbols)) return state.debutSet!.data;
  if (state.inflight.debutSet) return state.inflight.debutSet;
  state.inflight.debutSet = (async () => {
    const set = new Set<string>();
    try {
      const to = formatInTimeZone(new Date(), IST, "yyyy-MM-dd");
      const from = formatInTimeZone(new Date(Date.now() - 360 * 86400_000), IST, "yyyy-MM-dd");
      const res = await finedge.ipoCalendar(from, to);
      for (const ipo of res.data || []) {
        if (ipo.symbol) set.add(ipo.symbol.toUpperCase());
      }
    } catch {
      /* leave set empty; history-depth still applies */
    }
    state.debutSet = { data: set, at: Date.now() };
    return set;
  })().finally(() => {
    state.inflight.debutSet = null;
  });
  return state.inflight.debutSet;
}

// ---------- Symbol universe: names + codes (24h) ----------
// One bulk call for the whole listed universe, so a quarter's rows can render
// instantly (ticker/company/exchange) before per-stock profiles are fetched.
async function ensureUniverse(): Promise<Map<string, UniverseEntry>> {
  if (state.usingMock) {
    ensureMock();
    return new Map();
  }
  if (fresh(state.universe, TTL.symbols)) return state.universe!.data;
  if (state.inflight.universe) return state.inflight.universe;
  state.inflight.universe = (async () => {
    const map = new Map<string, UniverseEntry>();
    try {
      const syms = await finedge.stockSymbols();
      for (const s of syms) {
        if (!s.symbol) continue;
        map.set(s.symbol.toUpperCase(), { name: s.name || s.symbol, nse: s.nse_code || null, bse: s.bse_code || null });
      }
    } catch {
      /* keep empty; profiles still supply names */
    }
    state.universe = { data: map, at: Date.now() };
    return map;
  })().finally(() => {
    state.inflight.universe = null;
  });
  return state.inflight.universe;
}

// Debut cutoff: listings whose price history starts after this are "new".
function twoYearCutoff(): string {
  const d = new Date();
  return `${d.getUTCFullYear() - 2}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

// ---------- LTP (1min) ----------
async function ensureLtp(): Promise<Map<string, number>> {
  if (state.usingMock) {
    ensureMock();
    return state.ltp!.data;
  }
  if (SERVE_ONLY) return state.ltp?.data ?? new Map();
  if (fresh(state.ltp, TTL.ltp)) return state.ltp!.data;
  if (state.inflight.ltp) return state.inflight.ltp;
  state.inflight.ltp = (async () => {
    try {
      const rows = await fetchAllLtp();
      const map = new Map<string, number>();
      for (const r of rows) if (r.nse_code && r.last_price != null) map.set(r.nse_code.toUpperCase(), r.last_price);
      state.ltp = { data: map, at: Date.now() };
      return map;
    } catch {
      const prev = state.ltp?.data ?? new Map();
      state.ltp = { data: prev, at: Date.now() };
      return prev;
    } finally {
      state.inflight.ltp = null;
    }
  })();
  return state.inflight.ltp;
}

// ---------- Company profile: name / sector / industry / codes (30d) ----------
// Deliberately NOT on the 24h tier — these fields are near-static, and refreshing
// them daily for every symbol was the single largest recurring cost. The profile
// also reports a market cap, but the bulk-quote sweep owns that field, so we only
// take it when we have nothing better.
async function ensureProfile(ticker: string): Promise<void> {
  if (state.usingMock || SERVE_ONLY) return;
  const key = ticker.toUpperCase();
  const cached = state.symbols.get(key);
  if (cached && cached.profileAt > 0 && Date.now() - cached.profileAt < TTL.profile) return;
  const existing = state.inflight.profiles.get(key);
  if (existing) return existing;
  const p = (async () => {
    const now = Date.now();
    try {
      const profile = await finedge.companyProfile(key);
      const prev = state.symbols.get(key);
      const profileMcap = (profile.market_cap || 0) * 1e7;
      state.symbols.set(key, {
        data: {
          ticker: key,
          companyName: profile.name || key,
          exchange: profile.nse_code && profile.bse_code ? "BOTH" : profile.nse_code ? "NSE" : "BSE",
          nseCode: profile.nse_code || null,
          bseCode: profile.bse_code || null,
          sector: profile.sector || "Unclassified",
          industry: profile.industry || profile.macro_sector || "",
          // Keep the quote-derived mcap/ltp when we already have them; a profile
          // refresh must not blank out fresher fields owned by another tier.
          mCap: prev?.data.mCap || profileMcap,
          pe: prev?.data.pe ?? null,
          ltp: prev?.data.ltp ?? null,
          fetchTimestamp: new Date(now).toISOString(),
        },
        profileAt: now,
        quoteAt: prev?.quoteAt ?? 0,
        peDate: prev?.peDate ?? null,
      });
      state.finedgeLastSuccess = now;
      state.consecutiveFailures.finedge = 0;
    } catch {
      state.consecutiveFailures.finedge++;
      if (!state.symbols.has(key)) {
        state.symbols.set(key, {
          data: {
            ticker: key, companyName: key, exchange: "NSE", nseCode: key, bseCode: null,
            sector: "Unclassified", industry: "", mCap: 0, pe: null, ltp: null,
            fetchTimestamp: new Date(now).toISOString(),
          },
          profileAt: 0, // failed: don't let a stub suppress the next attempt
          quoteAt: 0,
          peDate: null,
        });
      }
    } finally {
      state.inflight.profiles.delete(key);
    }
  })();
  state.inflight.profiles.set(key, p);
  return p;
}

// ---------- Historical prices (24h, lazy, incremental) ----------
// daily-quotes only accepts a YEAR range (`from`/`to`), not dates — so the finest
// top-up we can ask for is "the year our newest close falls in, through now".
// That still beats the old hardcoded (2024, 2026), which re-downloaded three
// years of closes on every refresh and would have silently stopped fetching the
// current year in 2027.
//
// Closes for a past date never change, so responses are MERGED into what we hold
// rather than replacing it. Replacing would truncate the early history that
// `computeDebut` relies on (it reads the earliest close) the first time we did a
// current-year-only top-up.
const HISTORY_MIN_YEARS = 2; // debut detection needs ~2y of closes

async function ensureHistory(ticker: string): Promise<void> {
  if (state.usingMock || SERVE_ONLY) return;
  const key = ticker.toUpperCase();
  const held = state.histories.get(key) ?? null;
  if (fresh(held, TTL.prices)) return;
  const existing = state.inflight.histories.get(key);
  if (existing) return existing;
  const p = (async () => {
    const now = Date.now();
    const thisYear = Number(formatInTimeZone(new Date(), IST, "yyyy"));
    const havingDays = held ? Object.keys(held.data.closes).sort() : [];
    const newest = havingDays[havingDays.length - 1];
    // Re-request the year our newest close sits in (it may have gained days),
    // through the current year. With nothing held, go back far enough for debut.
    const from = newest ? Number(newest.slice(0, 4)) : thisYear - HISTORY_MIN_YEARS;
    try {
      const quotes = await finedge.dailyQuotes(key, from, thisYear);
      const fetched: Record<string, number> = {};
      for (const q of quotes.price || []) {
        if (q.quote_date && q.close_price != null) fetched[q.quote_date.slice(0, 10)] = q.close_price;
      }
      const merged = { ...(held?.data.closes ?? {}), ...fetched };
      state.histories.set(key, { data: { ticker: key, closes: merged }, at: now });
      // Write through only the rows we just fetched; the rest are already stored.
      if (Object.keys(fetched).length) db.savePrices(key, fetched, now);
    } catch {
      if (!state.histories.has(key)) state.histories.set(key, { data: { ticker: key, closes: {} }, at: now });
    } finally {
      state.inflight.histories.delete(key);
    }
  })();
  state.inflight.histories.set(key, p);
  return p;
}

// ---------- PE ratio (once per trading date, lazy) ----------
// Sourced from daily-price-ratios: take the most recent quote_date's `pe`.
// Prefers consolidated statements, falling back to standalone.
//
// Keyed by IST date, not by age: PE only changes when a new close prints, so one
// fetch per ticker per day is the floor. `peDate` is stamped even when the lookup
// yields nothing (small caps often have no ratios), which stops those tickers
// from being retried on every pass for the rest of the day.
async function ensurePeRatio(ticker: string): Promise<void> {
  if (state.usingMock || SERVE_ONLY) return;
  const key = ticker.toUpperCase();
  const sym = state.symbols.get(key);
  if (!sym) return;
  const today = istToday();
  if (sym.peDate === today) return;
  try {
    const year = Number(formatInTimeZone(new Date(), IST, "yyyy"));
    let res = await finedge.dailyPriceRatios(key, "c", year - 1, year);
    let ratios = res.price_ratios || [];
    if (ratios.length === 0) {
      res = await finedge.dailyPriceRatios(key, "s", year - 1, year);
      ratios = res.price_ratios || [];
    }
    if (ratios.length) {
      const latest = ratios.reduce((a, b) => (a.quote_date >= b.quote_date ? a : b));
      if (latest.pe != null && isFinite(latest.pe)) sym.data.pe = latest.pe;
    }
    sym.peDate = today; // resolved for today, even if no ratio came back
    state.finedgeLastSuccess = Date.now();
  } catch (e) {
    // A 4xx means this ticker has no ratios endpoint at all (BSE numeric codes,
    // delisted names). Stamp the date so we stop asking until tomorrow; without
    // this they are retried on every live-columns pass, forever. Transient
    // failures (429/5xx/timeouts) leave peDate unset so they retry immediately.
    const status = e instanceof FinedgeError ? e.status : 0;
    if (status >= 400 && status < 500 && status !== 429) sym.peDate = today;
  }
}

// ---------- Real earn/concall timestamps (from corp-announcements) ----------
// Normalize Finedge's "yyyy-MM-dd HH:mm:ss" (IST, no zone) to an IST-anchored ISO
// string so the formatters render the right local time. Date-only stays as-is.
function toIstIso(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?/.exec(t);
  return m ? `${m[1]}T${m[2]}:${m[3] ?? "00"}+05:30` : t;
}

const annMs = (iso: string | null): number => {
  const ms = iso ? Date.parse(toIstIso(iso)!) : NaN;
  return Number.isNaN(ms) ? 0 : ms;
};

// From a stock's announcements for a quarter window, pick the results-filing
// timestamp (earn) and the earnings con-call intimation (concall filing time +
// the PDF link, which alone carries the *scheduled* concall slot).
function pickEventTimes(anns: FinedgeCorpAnnouncement[]): { earn: string | null; concall: string | null; concallPdf: string | null } {
  const results = anns
    .filter((a) => /outcome of board meeting/i.test(a.category || "") && /result/i.test(a.description || ""))
    .sort((a, b) => a.announcement_date.localeCompare(b.announcement_date));
  const earnAnn = results[0] ?? null;

  // Con-call / analyst-meet intimations, excluding transcript/recording/presentation
  // follow-ups. Also accept generic categories (e.g. "Updates") when the doc clearly
  // is an earnings/analyst call — some companies (INFY) file it that way.
  const concallCands = anns.filter((a) => {
    const text = `${a.description || ""} ${a.pdf_file_link || ""}`.toLowerCase();
    if (/transcript|recording|audio|presentation|newspaper|outcome/.test(text)) return false;
    const catOk = /con\.?\s*call|analyst|investor meet/i.test(a.category || "");
    const keyOk = /earning.?call|con.?call|conference call|analyst.?meet/.test(text);
    return catOk || keyOk;
  });
  const anchor = earnAnn ? annMs(earnAnn.announcement_date) : 0;
  const isEarningsDoc = (a: FinedgeCorpAnnouncement) =>
    /earning|concall|con.?call|analyst.?call/i.test(a.pdf_file_link || "") ? 0 : 1;
  concallCands.sort((a, b) => {
    const e = isEarningsDoc(a) - isEarningsDoc(b);
    if (e !== 0) return e; // prefer the doc that looks like the earnings call
    return anchor
      ? Math.abs(annMs(a.announcement_date) - anchor) - Math.abs(annMs(b.announcement_date) - anchor)
      : b.announcement_date.localeCompare(a.announcement_date);
  });
  const concallAnn = concallCands[0] ?? null;

  return {
    earn: earnAnn ? toIstIso(earnAnn.announcement_date) : null,
    concall: concallAnn ? toIstIso(concallAnn.announcement_date) : null,
    concallPdf: concallAnn?.pdf_file_link || null,
  };
}

// A PDF at a given URL is an immutable document, so its parse result — including
// a failed parse — is cached forever, keyed by the parser version that produced
// it. Each miss costs a ~300KB download; each hit costs a SELECT.
async function concallFromPdfCached(url: string): Promise<string | null> {
  const hit = db.getPdfConcall(url, PARSER_VERSION);
  if (hit) return hit.concall;
  const parsed = await fetchConcallDatetimeFromPdf(url);
  db.savePdfConcall(url, parsed, PARSER_VERSION, Date.now());
  return parsed;
}

// Should we ask corp-announcements about this (ticker, quarter) again?
//
// The old rule was "never, once a row exists", and a row was only written when
// something resolved. That had two costs: stocks that resolve nothing were
// re-fetched on every single deep pass (11 of Q1FY27's 21 reported), and a stock
// whose concall intimation lands *after* its results filing never picked it up.
//
// Both filing times are immutable once they exist, so:
//   - both resolved            -> done forever
//   - quarter settled          -> done forever (nobody can file into it now)
//   - already checked today    -> wait for tomorrow
//   - otherwise               -> look again (a filing may land later today)
function shouldCheckEventTimes(mapKey: string, quarter: Quarter): boolean {
  const rec = state.eventTimes.get(mapKey);
  if (!rec) return true;
  if (rec.earn && rec.concall) return false;
  if (isSettledQuarter(quarter)) return false;
  return rec.checkedDate !== istToday();
}

// `parsePdf` (top-N stocks only): upgrade the concall from the intimation *filing*
// time to the actual *scheduled* datetime parsed out of the intimation PDF.
async function ensureEventTimes(ticker: string, quarter: Quarter, parsePdf: boolean): Promise<void> {
  if (state.usingMock || SERVE_ONLY) return;
  const key = ticker.toUpperCase();
  const mapKey = `${key}|${quarter}`;
  if (!shouldCheckEventTimes(mapKey, quarter)) return;
  const inflight = state.inflight.eventTimes.get(mapKey);
  if (inflight) return inflight;
  const p = (async () => {
    try {
      const w = announcementWindow(quarter);
      const anns = await finedge.corpAnnouncements(key, w.from, w.to);
      const picked = pickEventTimes(anns || []);
      let concall = picked.concall; // fallback: intimation filing time
      if (parsePdf && picked.concallPdf) {
        const exact = await concallFromPdfCached(picked.concallPdf);
        if (exact) concall = exact; // actual scheduled date+time from the PDF
      }
      const prev = state.eventTimes.get(mapKey);
      // Record the attempt even when nothing resolved — that's the negative cache.
      // Never let a null overwrite a time we already hold.
      const times: EventTimes = {
        earn: picked.earn ?? prev?.earn ?? null,
        concall: concall ?? prev?.concall ?? null,
        checkedDate: istToday(),
      };
      state.eventTimes.set(mapKey, times);
      db.saveEventTimes(key, quarter, times);
      state.finedgeLastSuccess = Date.now();
    } catch {
      /* leave unresolved (and unstamped) so a transient failure retries */
    } finally {
      state.inflight.eventTimes.delete(mapKey);
    }
  })();
  state.inflight.eventTimes.set(mapKey, p);
  return p;
}

// Full hydrate of a single symbol (profile + prices + PE). Used by the stock page.
async function ensureSymbol(ticker: string): Promise<void> {
  await Promise.all([ensureProfile(ticker), ensureHistory(ticker), ensurePeRatio(ticker)]);
}

// Bulk current quote (market cap + LTP) for many tickers — 100 per call.
async function bulkQuotes(tickers: string[]): Promise<Map<string, FinedgeQuote>> {
  const chunks: string[][] = [];
  for (let i = 0; i < tickers.length; i += 100) chunks.push(tickers.slice(i, i + 100));
  const results = await mapLimit(chunks, 3, async (chunk) => {
    try {
      return await finedge.quotes(chunk);
    } catch {
      return {} as Record<string, FinedgeQuote>;
    }
  });
  const map = new Map<string, FinedgeQuote>();
  for (const r of results) for (const [k, v] of Object.entries(r)) map.set(k.toUpperCase(), v);
  return map;
}

const saneMcapCr = (v: number | undefined): number => (v && v > 0 && v < 2_500_000 ? v : 0);

// Create/refresh a lightweight symbol stub from the universe (name/codes) + bulk
// quote (mcap/ltp), so a row can render before its full profile is fetched.
// `profileAt: 0` marks it as "profile not yet fetched" so the deep pass still runs.
function upsertStub(ticker: string, uni: Map<string, UniverseEntry>, quote: FinedgeQuote | undefined) {
  const existing = state.symbols.get(ticker);
  const mc = saneMcapCr(quote?.market_cap);
  const now = Date.now();
  // Already profiled: this sweep only carries quote fields, so update those.
  if (existing && existing.profileAt > 0) {
    if (mc > 0) existing.data.mCap = mc * 1e7;
    if (quote?.current_price != null) existing.data.ltp = quote.current_price;
    if (quote) existing.quoteAt = now;
    return;
  }
  const u = uni.get(ticker);
  const numeric = /^\d+$/.test(ticker);
  state.symbols.set(ticker, {
    profileAt: 0,
    quoteAt: quote ? now : existing?.quoteAt ?? 0,
    peDate: existing?.peDate ?? null,
    data: {
      ticker,
      companyName: u?.name || existing?.data.companyName || ticker,
      exchange: u?.nse && u?.bse ? "BOTH" : u?.nse ? "NSE" : u?.bse || numeric ? "BSE" : "NSE",
      nseCode: u?.nse ?? (numeric ? null : ticker),
      bseCode: u?.bse ?? (numeric ? ticker : null),
      sector: existing?.data.sector || "Unclassified",
      industry: existing?.data.industry || "",
      mCap: mc > 0 ? mc * 1e7 : existing?.data.mCap ?? 0,
      pe: existing?.data.pe ?? null,
      ltp: quote?.current_price ?? existing?.data.ltp ?? null,
      fetchTimestamp: new Date().toISOString(),
    },
  });
}

// ---------- Live columns (mcap / ltp / pe) ----------
// A settled quarter's drift, concall times and price history are historical fact
// and never re-fetched. But its rows still show *current* market cap, LTP and PE.
// Those would otherwise freeze at whatever we last stored, so refresh just them
// on their own tiers: one bulk-quote sweep (3 calls per 250 tickers) plus a PE
// pass that skips anything already resolved today. Profiles are untouched — they
// sit on the 30d tier — as are histories, corp-announcements and the PDFs.
async function refreshLiveColumns(quarter: Quarter): Promise<void> {
  if (SERVE_ONLY) return;
  const h = state.quarters.get(quarter);
  if (!h) return;
  const chosen = Array.from(h.chosen);
  const today = istToday();
  const quoteStale = chosen.some((t) => {
    const s = state.symbols.get(t);
    return !s || Date.now() - s.quoteAt >= TTL.quote;
  });
  const peStale = chosen.some((t) => state.symbols.get(t)?.peDate !== today);
  if (!quoteStale && !peStale) return;
  const inflight = state.inflight.liveColumns.get(quarter);
  if (inflight) return inflight;

  const p = (async () => {
    try {
      if (quoteStale) {
        const quoteMap = await bulkQuotes(chosen);
        const now = Date.now();
        for (const t of chosen) {
          const s = state.symbols.get(t);
          const q = quoteMap.get(t);
          if (!s || !q) continue;
          const mc = saneMcapCr(q.market_cap);
          if (mc > 0) s.data.mCap = mc * 1e7;
          if (q.current_price != null) s.data.ltp = q.current_price;
          s.quoteAt = now;
        }
      }
      // Each call self-skips when peDate is already today, so this costs nothing
      // on a second pass and never double-fetches across two quarters.
      if (peStale) await mapLimit(chosen, 6, ensurePeRatio);
      persist();
    } catch {
      /* leave the previous values in place */
    } finally {
      state.inflight.liveColumns.delete(quarter);
    }
  })();
  state.inflight.liveColumns.set(quarter, p);
  return p;
}

// ---------- Hydrate a quarter (two phases) ----------
// FAST (awaited): bulk-quote every reporting ticker, rank by market cap, keep the
// top MAX_SYMBOLS, and create stub rows (name/mcap/ltp) — the table renders now.
// DEEP (background): fetch company profiles (sector) for the chosen, and price
// history for already-reported stocks (drift). The client polls until it's done.
async function ensureQuarter(quarter: Quarter): Promise<void> {
  if (state.usingMock) {
    ensureMock();
    return;
  }
  if (SERVE_ONLY) return; // rows are whatever the ingester last wrote
  const h = state.quarters.get(quarter);
  if (h && h.deepDone && Date.now() - h.at < quarterTtl(quarter, TTL.quarter)) {
    // Historical data is done; top up the live columns in the background.
    void refreshLiveColumns(quarter).catch(() => {});
    return;
  }
  // The FAST path has already run for this quarter and the DEEP pass is still
  // filling in behind it. The client polls /api/events every 2.5s until deepDone,
  // and without this guard each poll would re-run the whole FAST path — including
  // a bulk-quote sweep of every reporting ticker (46 calls for a 4,510-ticker
  // quarter). Rows are already renderable; just let the deep pass finish.
  if (h && state.inflight.deep.has(quarter)) return;

  const existing = state.inflight.quarters.get(quarter);
  if (existing) return existing;

  const p = (async () => {
    try {
      const qEvents = await ensureQuarterEvents(quarter);
      const tickers = Array.from(new Set(qEvents.map((e) => e.ticker)));
      const total = tickers.length;

      // Names come from cached universe if we have it, else the profile (deep pass).
      const uni = state.universe?.data ?? new Map<string, UniverseEntry>();
      const quoteMap = await bulkQuotes(tickers);
      const ranked = [...tickers].sort(
        (a, b) => saneMcapCr(quoteMap.get(b)?.market_cap) - saneMcapCr(quoteMap.get(a)?.market_cap)
      );
      const chosenList = ranked.slice(0, MAX_SYMBOLS);
      for (const t of chosenList) upsertStub(t, uni, quoteMap.get(t));

      state.quarters.set(quarter, {
        at: Date.now(),
        loaded: chosenList.length,
        total,
        capped: total > chosenList.length,
        chosen: new Set(chosenList),
        deepDone: false,
      });

      // DEEP pass in the background (deduped per quarter).
      if (!state.inflight.deep.has(quarter)) {
        const deep = (async () => {
          const today = formatInTimeZone(new Date(), IST, "yyyy-MM-dd");
          const earnByTicker = new Map(qEvents.map((e) => [e.ticker, e.earnDate]));
          const reported = chosenList.filter((t) => {
            const d = earnByTicker.get(t);
            return d != null && d.slice(0, 10) <= today;
          });
          await mapLimit(chosenList, 8, ensureProfile);
          // Re-apply the sweep's quote fields over the freshly-written profiles.
          const quotedAt = Date.now();
          for (const t of chosenList) {
            const s = state.symbols.get(t);
            const q = quoteMap.get(t);
            if (s && q) {
              const mc = saneMcapCr(q.market_cap);
              if (mc > 0) s.data.mCap = mc * 1e7;
              if (q.current_price != null) s.data.ltp = q.current_price;
              s.quoteAt = quotedAt;
            }
          }
          // Only fetch prices for rows whose drift window is still open. A stock
          // that reported early in the quarter has a settled 3-day window; its
          // deltas can no longer move, so its history is not worth re-pulling.
          const evByTicker = new Map(qEvents.map((e) => [e.ticker, e]));
          const needHistory = reported.filter((t) => {
            const ev = evByTicker.get(t);
            return !ev || !isDriftFinal(ev, state.histories.get(t)?.data);
          });
          await mapLimit(needHistory, 8, ensureHistory);
          await mapLimit(chosenList, 6, ensurePeRatio);
          // Real earn/concall timestamps only exist once a stock has filed — reported set.
          // PDF-parse the exact concall slot only for the top-N reported stocks by mcap
          // (chosenList is mcap-ranked); the rest fall back to intimation filing time.
          const pdfSet = new Set(chosenList.slice(0, CONCALL_PDF_TOP_N));
          await mapLimit(reported, 5, (t) => ensureEventTimes(t, quarter, pdfSet.has(t)));
          const rec = state.quarters.get(quarter);
          if (rec) rec.deepDone = true;
          void persist();
        })().finally(() => state.inflight.deep.delete(quarter));
        state.inflight.deep.set(quarter, deep);
      }
    } finally {
      state.inflight.quarters.delete(quarter);
    }
  })();
  state.inflight.quarters.set(quarter, p);
  return p;
}

// ---------- Base load (decides mock vs live) ----------
async function ensureBase(): Promise<void> {
  state.usingMock = !hasFinedgeKey();
  if (state.usingMock) {
    ensureMock();
    return;
  }
  // Restore from disk first — makes restarts instant.
  if (!state.diskTried) await loadFromDisk();
  if (SERVE_ONLY) {
    // The ingester writes SQLite from another process; pick its work up.
    if (Date.now() - state.loadedAt > SERVE_RELOAD_MS) readAll();
    return; // never reach upstream
  }
  // Only the light, universal feeds here — results-calendar is fetched per quarter.
  await Promise.all([ensureHolidays(), ensureLtp(), ensureDebutSet()]);
  persist();
  prewarm();
}

// ---------- Row building ----------
async function calendar(): Promise<TradingCalendar> {
  return new TradingCalendar(await ensureHolidays());
}

// Live debut: a recent IPO listing, or a short price history (< ~2 years).
// Mock keeps the event-based definition (its data has proper multi-quarter history).
function computeDebut(ev: EarningsEvent, allEvents: EarningsEvent[], history: PriceHistory | undefined): boolean {
  if (state.usingMock) return isDebut(ev.ticker, ev.quarter, allEvents);
  if (state.debutSet?.data.has(ev.ticker)) return true;
  if (history) {
    const days = Object.keys(history.closes).sort();
    if (days.length > 0 && days[0] > twoYearCutoff()) return true;
  }
  return false;
}

function buildRow(ev: EarningsEvent, allEvents: EarningsEvent[], ltp: Map<string, number>): Row | null {
  const symSlice = state.symbols.get(ev.ticker);
  if (!symSlice) return null;
  const sym = symSlice.data;
  const history = state.histories.get(ev.ticker)?.data;
  const drift = calculateDrift(ev, history);
  // Prefer real timestamps (date+time) from corp-announcements; fall back to the
  // date-only results-calendar values. Drift still uses the raw event dates.
  const et = state.eventTimes.get(`${ev.ticker}|${ev.quarter}`);
  const earnDisplay = et?.earn ?? ev.earnDate;
  const concallDisplay = et?.concall ?? ev.concallDatetime;
  // LTP preference: internal prices (refreshed every 60s) -> Finedge bulk-quote
  // price stored on the symbol (up to a day old, but covers BSE-only codes the
  // internal feed lacks) -> last close.
  const price = ltp.get(sym.nseCode?.toUpperCase() || ev.ticker) ?? sym.ltp ?? latestClose(history);
  return {
    ticker: sym.ticker,
    companyName: sym.companyName,
    exchange: sym.exchange,
    nseCode: sym.nseCode,
    bseCode: sym.bseCode,
    sector: sym.sector,
    mCap: sym.mCap,
    mCapCr: sym.mCap / 1e7,
    pe: sym.pe ?? null,
    ltp: price,
    quarter: ev.quarter,
    earnDate: earnDisplay,
    concallDatetime: concallDisplay,
    deltaEarn: drift.deltaEarn,
    deltaCall1D: drift.deltaCall1D,
    deltaCall2D: drift.deltaCall2D,
    deltaCall3D: drift.deltaCall3D,
    baselinePrice: drift.baselinePrice,
    hasBaseline: drift.hasBaseline,
    isDebut: computeDebut(ev, allEvents, history),
  };
}

// ---------- Feed status ----------
function feedStatus(): FeedStatus {
  const now = Date.now();
  const ageMin = (t: number | null) => (t == null ? null : Math.floor((now - t) / 60000));
  const freshness = (t: number | null): "Fresh" | "Stale" => (t != null && now - t <= 2 * REFRESH_MS ? "Fresh" : "Stale");
  return {
    finedge: freshness(state.finedgeLastSuccess),
    earnings: freshness(state.earningsLastSuccess),
    finedgeLastSuccess: state.finedgeLastSuccess ? new Date(state.finedgeLastSuccess).toISOString() : null,
    earningsLastSuccess: state.earningsLastSuccess ? new Date(state.earningsLastSuccess).toISOString() : null,
    finedgeAgeMin: ageMin(state.finedgeLastSuccess),
    earningsAgeMin: ageMin(state.earningsLastSuccess),
    consecutiveFailures: { ...state.consecutiveFailures },
    finedgeUnavailable: state.consecutiveFailures.finedge >= 3,
    earningsUnavailable: state.consecutiveFailures.earnings >= 3,
    usingMockData: state.usingMock,
  };
}

// ---------- SQLite persistence (survives server restarts) ----------
// Reads are served from the in-memory Maps above; this only mirrors them to disk.
// Per-row `fetched_at` means each TTL is evaluated independently on load, and a
// settled quarter's data is restored as permanently fresh.
let persistTimer: ReturnType<typeof setTimeout> | null = null;

// Persist is best-effort and debounced; failures never affect the request.
// Prices and event_times are written through at fetch time, not here.
function persist(): void {
  if (state.usingMock) return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try {
      db.flush({
        finedgeLastSuccess: state.finedgeLastSuccess,
        earningsLastSuccess: state.earningsLastSuccess,
        holidays: state.holidays,
        universe: state.universe,
        ltp: state.ltp,
        debut: state.debutSet,
        events: state.events?.data ?? [],
        eventQuarters: state.eventQuarters,
        symbols: state.symbols,
        quarters: state.quarters,
      });
    } catch {
      /* ignore */
    }
  }, 400);
}

// How often a `web` process re-reads SQLite. The ingester runs in another
// process, so without this the served data would be frozen at whatever this
// process happened to load at boot.
const SERVE_RELOAD_MS = Number(process.env.PCD_SERVE_RELOAD_MS) || 60_000;

async function loadFromDisk(): Promise<boolean> {
  if (state.diskTried) return false;
  state.diskTried = true;
  return readAll();
}

// Re-read SQLite into the in-memory maps, regardless of diskTried.
function readAll(): boolean {
  try {
    const s = db.loadAll();
    if (!s) return false;
    state.finedgeLastSuccess = s.finedgeLastSuccess;
    state.earningsLastSuccess = s.earningsLastSuccess;
    state.holidays = s.holidays;
    state.universe = s.universe;
    state.ltp = s.ltp;
    state.debutSet = s.debut;
    state.events = s.events.length ? { data: s.events, at: Date.now() } : null;
    state.eventQuarters = s.eventQuarters;
    state.symbols = s.symbols;
    state.histories = s.histories;
    state.eventTimes = s.eventTimes; // never expired
    state.quarters = s.quarters;
    state.loadedAt = Date.now();
    return true;
  } catch {
    return false;
  }
}

// Kick off default-quarter hydration in the background at boot so it's ready
// before the user navigates.
function prewarm(): void {
  if (state.prewarmed || state.usingMock) return;
  state.prewarmed = true;
  void ensureQuarter(DEFAULT_QUARTER).catch(() => {});
}

// ---------- Public API ----------

export async function getStatus(): Promise<StatusPayload> {
  await ensureBase();
  const cal = await calendar();
  return {
    feed: feedStatus(),
    market: marketStatus(new Date(), cal),
    serverTimeIST: new Date().toISOString(),
  };
}

export async function getSectors(): Promise<string[]> {
  await ensureBase();
  await ensureQuarter(DEFAULT_QUARTER);
  const set = new Set<string>();
  for (const s of state.symbols.values()) set.add(s.data.sector || "Unclassified");
  return Array.from(set).sort();
}

export function getQuarters(): Quarter[] {
  return [...SELECTABLE_QUARTERS];
}

// ---------- Ingestion (the only thing allowed to spend API budget) ----------

export interface IngestReport {
  startedAt: string;
  durationMs: number;
  quarters: Array<{ quarter: Quarter; loaded: number; total: number; settled: boolean }>;
  calls: { total: number; attempts: number; errors: number; byEndpoint: Record<string, number> };
  ok: boolean;
  error?: string;
}

// Hydrate the given quarters to completion. Unlike a page request, this AWAITS
// the background deep pass — the whole point is that when this returns, the DB
// is complete and the web tier has nothing left to fetch.
export async function ingest(quarters: Quarter[] = [...SELECTABLE_QUARTERS]): Promise<IngestReport> {
  if (SERVE_ONLY) throw new Error("PCD_ROLE=web cannot ingest");
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const before = metricsSnapshot();
  const report: IngestReport["quarters"] = [];
  let ok = true;
  let error: string | undefined;

  try {
    await ensureBase();
    for (const q of quarters) {
      await ensureQuarter(q);
      // ensureQuarter returns as soon as rows are renderable; the expensive work
      // (profiles, histories, corp-announcements, PDFs) runs detached. Wait for it.
      await state.inflight.deep.get(q)?.catch(() => {});
      await state.inflight.liveColumns.get(q)?.catch(() => {});
      const h = state.quarters.get(q);
      report.push({ quarter: q, loaded: h?.loaded ?? 0, total: h?.total ?? 0, settled: isSettledQuarter(q) });
    }
  } catch (e) {
    ok = false;
    error = e instanceof Error ? e.message : String(e);
  }

  // Flush is debounced; force the final state out before we claim to be done.
  await new Promise((r) => setTimeout(r, 500));

  // Counters are process-lifetime, so every figure here is a delta for THIS run.
  // (byEndpoint used to report absolutes, which made a 1-call run look like 500.)
  const after = metricsSnapshot();
  const byEndpoint: Record<string, number> = {};
  for (const [k, v] of Object.entries(after.byEndpoint)) {
    const delta = v.calls - (before.byEndpoint[k]?.calls ?? 0);
    if (delta > 0) byEndpoint[k] = delta;
  }
  const result: IngestReport = {
    startedAt,
    durationMs: Date.now() - t0,
    quarters: report,
    calls: {
      total: after.totals.calls - before.totals.calls,
      attempts: after.totals.attempts - before.totals.attempts,
      errors: after.totals.errors - before.totals.errors,
      byEndpoint,
    },
    ok,
    error,
  };
  try {
    db.putMeta("lastIngest", JSON.stringify(result));
  } catch {
    /* reporting must not fail the run */
  }
  return result;
}

export function lastIngest(): IngestReport | null {
  try {
    const raw = db.readMeta("lastIngest");
    return raw ? (JSON.parse(raw) as IngestReport) : null;
  } catch {
    return null;
  }
}

export async function getEvents(quarter: Quarter): Promise<EventsPayload> {
  await ensureBase();
  await ensureQuarter(quarter);
  const ltp = await ensureLtp();
  const allEvents = state.events?.data ?? [];
  const h = state.quarters.get(quarter);
  const chosen = h?.chosen; // undefined for mock (mock includes all)
  const rows: Row[] = [];
  for (const ev of allEvents) {
    if (ev.quarter !== quarter) continue;
    if (chosen && !chosen.has(ev.ticker)) continue;
    const row = buildRow(ev, allEvents, ltp);
    if (row) rows.push(row);
  }
  rows.sort((a, b) => {
    if (!a.concallDatetime) return 1;
    if (!b.concallDatetime) return -1;
    return a.concallDatetime.localeCompare(b.concallDatetime);
  });
  return {
    quarter,
    rows,
    totalCount: rows.length,
    generatedAt: new Date().toISOString(),
    hydration: h ? { loaded: h.loaded, totalTickers: h.total, capped: h.capped } : undefined,
    hydrating: h ? !h.deepDone : false,
  };
}

export interface DayPayload {
  date: string;
  quarter: Quarter;
  rows: Row[];
  totalCount: number;
  hydrating: boolean;
}

// Concall events on ONE specific date (opens in a dedicated day-view page).
export async function getEventsForDate(dateISO: string): Promise<DayPayload> {
  await ensureBase();
  const date = dateISO.slice(0, 10);
  const quarter = quarterFromResultDate(date);
  await ensureQuarter(quarter);
  const ltp = await ensureLtp();
  const evs = allEvents();
  const h = state.quarters.get(quarter);
  const chosen = h?.chosen;
  const rows: Row[] = [];
  for (const ev of evs) {
    if (ev.quarter !== quarter) continue;
    if (chosen && !chosen.has(ev.ticker)) continue;
    if (!ev.concallDatetime || ev.concallDatetime.slice(0, 10) !== date) continue;
    const row = buildRow(ev, evs, ltp);
    if (row) rows.push(row);
  }
  rows.sort((a, b) => b.mCapCr - a.mCapCr);
  return { date, quarter, rows, totalCount: rows.length, hydrating: h ? !h.deepDone : false };
}

// Quarters whose earnings window reaches today or later (candidates for upcoming).
function futureQuarters(): Quarter[] {
  const today = formatInTimeZone(new Date(), IST, "yyyy-MM-dd");
  return SELECTABLE_QUARTERS.filter((q) => announcementWindow(q).to >= today);
}

export async function getUpcoming(): Promise<{ rows: Row[]; asOfIST: string; generatedAt: string }> {
  await ensureBase();
  const qs = futureQuarters();
  await Promise.all(qs.map(ensureQuarter));
  const ltp = await ensureLtp();
  const allEvents = state.events?.data ?? [];
  const today = formatInTimeZone(new Date(), IST, "yyyy-MM-dd");
  const qset = new Set(qs);
  const chosen = new Set<string>();
  for (const q of qs) for (const t of state.quarters.get(q)?.chosen ?? []) chosen.add(t);
  const rows: Row[] = [];
  for (const ev of allEvents) {
    if (!qset.has(ev.quarter)) continue;
    if (chosen.size && !chosen.has(ev.ticker)) continue;
    if (!ev.concallDatetime || ev.concallDatetime.slice(0, 10) < today) continue;
    const row = buildRow(ev, allEvents, ltp);
    if (row) rows.push(row);
  }
  rows.sort((a, b) => (a.concallDatetime! < b.concallDatetime! ? -1 : 1));
  return { rows, asOfIST: today, generatedAt: new Date().toISOString() };
}

export interface StockDetail {
  symbol: Symbol;
  rows: Row[];
  history: { date: string; close: number }[]; // recent daily closes for the chart
}

export async function getStockDetail(symbol: string): Promise<StockDetail | null> {
  await ensureBase();
  // Make sure at least the current quarter's events are loaded for the drift table.
  if (!state.usingMock) await ensureQuarterEvents(DEFAULT_QUARTER).catch(() => {});
  const key = symbol.toUpperCase();
  await ensureSymbol(key); // fetch this one regardless of quarter caps
  const symSlice = state.symbols.get(key);
  if (!symSlice) return null;
  const ltp = await ensureLtp();
  const allEvents = state.events?.data ?? [];
  const rows: Row[] = [];
  for (const ev of allEvents) {
    if (ev.ticker !== key) continue;
    const row = buildRow(ev, allEvents, ltp);
    if (row) rows.push(row);
  }
  rows.sort((a, b) => ((a.concallDatetime ?? "") > (b.concallDatetime ?? "") ? -1 : 1));

  // Recent price history (last ~140 trading days) for the price chart.
  const hist = state.histories.get(key)?.data;
  const history = hist
    ? Object.keys(hist.closes)
        .sort()
        .slice(-140)
        .map((date) => ({ date, close: hist.closes[date] }))
    : [];

  const price = ltp.get(symSlice.data.nseCode?.toUpperCase() || key) ?? latestClose(hist);
  return { symbol: { ...symSlice.data, ltp: price }, rows, history };
}

// Clear caches and force a fresh ingest on next access.
//
// `hard` also drops prices + the PDF-parsed concall times. Those are immutable
// facts that cost thousands of API calls and ~140 PDF downloads per quarter to
// rebuild, so a normal refresh keeps them and only re-pulls the live-ish feeds
// (quotes, LTP, profiles, calendar).
export async function refresh(hard = false): Promise<void> {
  // A serving process owns no data — it must never wipe what the ingester wrote.
  // The honest "refresh" for it is to re-read SQLite.
  if (SERVE_ONLY) {
    readAll();
    return;
  }
  state.holidays = null;
  state.events = null;
  state.eventQuarters.clear();
  state.debutSet = null;
  state.universe = null;
  state.ltp = null;
  state.symbols.clear();
  state.quarters.clear();
  if (hard) {
    state.histories.clear();
    state.eventTimes.clear();
  }
  state.mockBuilt = false;
  state.prewarmed = false;
  state.diskTried = true; // don't reload what we just cleared
  if (!state.usingMock) {
    try {
      db.reset(hard);
    } catch {
      /* ignore */
    }
  }
  await ensureBase();
}
