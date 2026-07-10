// SQLite persistence for the store (replaces the .pcd-cache/store.json blob).
//
// Why a DB rather than a JSON snapshot: the JSON cache expired as a single unit
// after 24h, so *immutable* data was thrown away and re-fetched every day —
// notably the concall slots parsed out of intimation PDFs (a ~300KB download
// each, ~140 of them per completed quarter). Here every row carries its own
// `fetched_at`, and data for a settled quarter never expires at all.
//
// The in-memory Maps in store.ts remain the hot read path; this module is only
// the durable mirror. Cheap tables are flushed on a debounce; the expensive
// ones (prices, event_times) are written through the moment they're fetched.

import Database from "better-sqlite3";
import { existsSync, mkdirSync } from "fs";
import path from "path";
import type { EarningsEvent, PriceHistory, Quarter, Symbol } from "@/lib/types";

export interface EventTimes {
  earn: string | null;
  concall: string | null;
  // IST date we last asked corp-announcements about this (ticker, quarter).
  // Lets us remember "looked, found nothing" without pretending it's permanent
  // while the quarter is still open and the company may yet file.
  checkedDate: string | null;
}

// Freshness is tracked per *field group*, not per row, because the three groups
// change at wildly different rates:
//   profileAt — name/sector/industry/codes. Near-static; 30d TTL.
//   quoteAt   — market cap + LTP from the bulk quote endpoint. Daily.
//   peDate    — the IST date (yyyy-MM-dd) whose PE we hold. PE only moves on a
//               new close, so one fetch per ticker per day is the floor. Set
//               even when the lookup finds nothing, as a same-day negative cache.
export interface SymbolEntry {
  data: Symbol;
  profileAt: number;
  quoteAt: number;
  peDate: string | null;
}

export interface QuarterHydration {
  at: number;
  loaded: number;
  total: number;
  capped: boolean;
  chosen: Set<string>;
  deepDone: boolean;
}

export interface UniverseEntry {
  name: string;
  nse: string | null;
  bse: string | null;
}

export interface DbSnapshot {
  finedgeLastSuccess: number | null;
  earningsLastSuccess: number | null;
  holidays: { data: string[]; at: number } | null;
  universe: { data: Map<string, UniverseEntry>; at: number } | null;
  ltp: { data: Map<string, number>; at: number } | null;
  debut: { data: Set<string>; at: number } | null;
  events: EarningsEvent[];
  eventQuarters: Map<Quarter, number>;
  symbols: Map<string, SymbolEntry>;
  histories: Map<string, { data: PriceHistory; at: number }>;
  eventTimes: Map<string, EventTimes>;
  quarters: Map<Quarter, QuarterHydration>;
}

const DB_DIR = path.join(process.cwd(), ".pcd-cache");
const DB_FILE = path.join(DB_DIR, "store.db");
const SCHEMA_VERSION = 3;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS symbols (
  ticker          TEXT PRIMARY KEY,
  company_name    TEXT NOT NULL,
  exchange        TEXT NOT NULL,
  nse_code        TEXT,
  bse_code        TEXT,
  sector          TEXT NOT NULL,
  industry        TEXT NOT NULL,
  mcap            REAL NOT NULL,
  pe              REAL,
  ltp             REAL,
  fetch_timestamp TEXT NOT NULL,
  fetched_at      INTEGER NOT NULL,
  profile_at      INTEGER NOT NULL DEFAULT 0,
  quote_at        INTEGER NOT NULL DEFAULT 0,
  pe_date         TEXT
);
CREATE TABLE IF NOT EXISTS events (
  ticker           TEXT NOT NULL,
  quarter          TEXT NOT NULL,
  earn_date        TEXT,
  concall_datetime TEXT,
  PRIMARY KEY (ticker, quarter)
);
CREATE TABLE IF NOT EXISTS event_quarters (
  quarter    TEXT PRIMARY KEY,
  fetched_at INTEGER NOT NULL
);
-- Resolved earn/concall timestamps. Expensive (corp-announcements + PDF parse)
-- and immutable once a company has filed, so these rows are never expired.
CREATE TABLE IF NOT EXISTS event_times (
  ticker       TEXT NOT NULL,
  quarter      TEXT NOT NULL,
  earn         TEXT,
  concall      TEXT,
  checked_date TEXT,
  PRIMARY KEY (ticker, quarter)
);
-- Parsed concall slot keyed by the announcement PDF's URL. A given PDF's text
-- never changes, so both hits and parse failures are cached permanently — but
-- only for the parser that produced them, so improving the regexes re-parses.
CREATE TABLE IF NOT EXISTS pdf_cache (
  url            TEXT PRIMARY KEY,
  concall        TEXT,
  parser_version INTEGER NOT NULL,
  parsed_at      INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS prices (
  ticker TEXT NOT NULL,
  date   TEXT NOT NULL,
  close  REAL NOT NULL,
  PRIMARY KEY (ticker, date)
);
CREATE TABLE IF NOT EXISTS price_meta (
  ticker     TEXT PRIMARY KEY,
  fetched_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS quarters (
  quarter    TEXT PRIMARY KEY,
  fetched_at INTEGER NOT NULL,
  loaded     INTEGER NOT NULL,
  total      INTEGER NOT NULL,
  capped     INTEGER NOT NULL,
  deep_done  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS quarter_chosen (
  quarter TEXT NOT NULL,
  ticker  TEXT NOT NULL,
  PRIMARY KEY (quarter, ticker)
);
CREATE TABLE IF NOT EXISTS holidays  (date   TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS debut     (ticker TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS universe  (ticker TEXT PRIMARY KEY, name TEXT NOT NULL, nse TEXT, bse TEXT);
CREATE TABLE IF NOT EXISTS ltp       (ticker TEXT PRIMARY KEY, price REAL NOT NULL);
CREATE INDEX IF NOT EXISTS idx_events_quarter ON events (quarter);
CREATE INDEX IF NOT EXISTS idx_prices_ticker  ON prices (ticker);
`;

const g = globalThis as unknown as { __pcdDb?: Database.Database };

export function getDb(): Database.Database {
  if (g.__pcdDb) return g.__pcdDb;
  if (!existsSync(DB_DIR)) mkdirSync(DB_DIR, { recursive: true });
  const db = new Database(DB_FILE);
  // WAL keeps reads non-blocking while the background deep pass writes.
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.exec(SCHEMA);
  migrate(db);
  g.__pcdDb = db;
  return db;
}

// Additive migrations only — the point of the DB is that adding a field never
// discards the rows we already paid API calls for. Bump SCHEMA_VERSION and add
// an `if (from < N)` block; never drop a table to "reset" a shape.
function migrate(db: Database.Database): void {
  const from = (db.pragma("user_version", { simple: true }) as number) ?? 0;
  if (from >= SCHEMA_VERSION) return;

  // v2: split the single `fetched_at` into per-field-group freshness. Existing
  // rows inherit their old timestamp for profile + quote, and a null pe_date so
  // PE refreshes once on first access rather than being trusted indefinitely.
  if (from < 2) {
    const cols = (db.pragma("table_info(symbols)") as { name: string }[]).map((c) => c.name);
    if (!cols.includes("profile_at")) db.exec("ALTER TABLE symbols ADD COLUMN profile_at INTEGER NOT NULL DEFAULT 0");
    if (!cols.includes("quote_at")) db.exec("ALTER TABLE symbols ADD COLUMN quote_at INTEGER NOT NULL DEFAULT 0");
    if (!cols.includes("pe_date")) db.exec("ALTER TABLE symbols ADD COLUMN pe_date TEXT");
    db.exec("UPDATE symbols SET profile_at = fetched_at, quote_at = fetched_at WHERE profile_at = 0");
  }

  // v3: remember when we last checked for event times, and cache PDF parses.
  // Existing rows keep checked_date NULL — they all carry at least one resolved
  // time (the old code only stored those), so they are treated as settled facts.
  if (from < 3) {
    const cols = (db.pragma("table_info(event_times)") as { name: string }[]).map((c) => c.name);
    if (!cols.includes("checked_date")) db.exec("ALTER TABLE event_times ADD COLUMN checked_date TEXT");
  }

  db.pragma(`user_version = ${SCHEMA_VERSION}`);
}

// ---------- meta ----------
function setMeta(db: Database.Database, key: string, value: string | number | null): void {
  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    key,
    value == null ? null : String(value)
  );
}

// Free-form meta for things outside the typed snapshot (e.g. the last ingest report).
export function putMeta(key: string, value: string): void {
  setMeta(getDb(), key, value);
}

export function readMeta(key: string): string | null {
  const r = getDb().prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string | null } | undefined;
  return r?.value ?? null;
}

function getMetaNum(db: Database.Database, key: string): number | null {
  const r = db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string | null } | undefined;
  if (!r || r.value == null) return null;
  const n = Number(r.value);
  return Number.isFinite(n) ? n : null;
}

// ---------- write-through (expensive data, saved the moment it lands) ----------

// A symbol's full price history. Rows are (ticker, date) keyed, so re-fetching a
// ticker whose history grew by a day only rewrites the days it returned.
export function savePrices(ticker: string, closes: Record<string, number>, at: number): void {
  const db = getDb();
  const ins = db.prepare("INSERT INTO prices (ticker, date, close) VALUES (?, ?, ?) ON CONFLICT(ticker, date) DO UPDATE SET close = excluded.close");
  const meta = db.prepare("INSERT INTO price_meta (ticker, fetched_at) VALUES (?, ?) ON CONFLICT(ticker) DO UPDATE SET fetched_at = excluded.fetched_at");
  db.transaction(() => {
    for (const [date, close] of Object.entries(closes)) ins.run(ticker, date, close);
    meta.run(ticker, at);
  })();
}

// The PDF-parsed concall slot / filing times. Never expired, never overwritten
// with nulls once resolved — but `checked_date` always advances, so a row with
// nothing resolved still records that we looked.
export function saveEventTimes(ticker: string, quarter: Quarter, times: EventTimes): void {
  getDb()
    .prepare(
      `INSERT INTO event_times (ticker, quarter, earn, concall, checked_date) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(ticker, quarter) DO UPDATE SET
         earn         = COALESCE(excluded.earn,    event_times.earn),
         concall      = COALESCE(excluded.concall, event_times.concall),
         checked_date = excluded.checked_date`
    )
    .run(ticker, quarter, times.earn, times.concall, times.checkedDate);
}

// PDF parse cache. Returns `undefined` on a miss and `{concall}` on a hit —
// where `concall: null` is a real, cached "this PDF yields nothing" result, so a
// failed parse never re-downloads 300KB.
export function getPdfConcall(url: string, parserVersion: number): { concall: string | null } | undefined {
  const r = getDb()
    .prepare("SELECT concall FROM pdf_cache WHERE url = ? AND parser_version = ?")
    .get(url, parserVersion) as { concall: string | null } | undefined;
  return r ? { concall: r.concall } : undefined;
}

export function savePdfConcall(url: string, concall: string | null, parserVersion: number, at: number): void {
  getDb()
    .prepare(
      `INSERT INTO pdf_cache (url, concall, parser_version, parsed_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(url) DO UPDATE SET concall = excluded.concall,
         parser_version = excluded.parser_version, parsed_at = excluded.parsed_at`
    )
    .run(url, concall, parserVersion, at);
}

// ---------- debounced flush (cheap tables) ----------

export interface FlushInput {
  finedgeLastSuccess: number | null;
  earningsLastSuccess: number | null;
  holidays: { data: string[]; at: number } | null;
  universe: { data: Map<string, UniverseEntry>; at: number } | null;
  ltp: { data: Map<string, number>; at: number } | null;
  debut: { data: Set<string>; at: number } | null;
  events: EarningsEvent[];
  eventQuarters: Map<Quarter, number>;
  symbols: Map<string, SymbolEntry>;
  quarters: Map<Quarter, QuarterHydration>;
}

export function flush(s: FlushInput): void {
  const db = getDb();
  const symIns = db.prepare(
    `INSERT INTO symbols (ticker, company_name, exchange, nse_code, bse_code, sector, industry, mcap, pe, ltp, fetch_timestamp, fetched_at, profile_at, quote_at, pe_date)
     VALUES (@ticker, @companyName, @exchange, @nseCode, @bseCode, @sector, @industry, @mCap, @pe, @ltp, @fetchTimestamp, @fetchedAt, @profileAt, @quoteAt, @peDate)
     ON CONFLICT(ticker) DO UPDATE SET
       company_name = excluded.company_name, exchange = excluded.exchange,
       nse_code = excluded.nse_code, bse_code = excluded.bse_code,
       sector = excluded.sector, industry = excluded.industry, mcap = excluded.mcap,
       pe = COALESCE(excluded.pe, symbols.pe), ltp = excluded.ltp,
       fetch_timestamp = excluded.fetch_timestamp, fetched_at = excluded.fetched_at,
       profile_at = excluded.profile_at, quote_at = excluded.quote_at, pe_date = excluded.pe_date`
  );
  const evIns = db.prepare(
    `INSERT INTO events (ticker, quarter, earn_date, concall_datetime) VALUES (?, ?, ?, ?)
     ON CONFLICT(ticker, quarter) DO UPDATE SET earn_date = excluded.earn_date, concall_datetime = excluded.concall_datetime`
  );
  const eqIns = db.prepare("INSERT INTO event_quarters (quarter, fetched_at) VALUES (?, ?) ON CONFLICT(quarter) DO UPDATE SET fetched_at = excluded.fetched_at");
  const qIns = db.prepare(
    `INSERT INTO quarters (quarter, fetched_at, loaded, total, capped, deep_done) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(quarter) DO UPDATE SET fetched_at = excluded.fetched_at, loaded = excluded.loaded,
       total = excluded.total, capped = excluded.capped, deep_done = excluded.deep_done`
  );
  const qcIns = db.prepare("INSERT OR IGNORE INTO quarter_chosen (quarter, ticker) VALUES (?, ?)");
  const uniIns = db.prepare("INSERT INTO universe (ticker, name, nse, bse) VALUES (?, ?, ?, ?) ON CONFLICT(ticker) DO UPDATE SET name = excluded.name, nse = excluded.nse, bse = excluded.bse");
  const ltpIns = db.prepare("INSERT INTO ltp (ticker, price) VALUES (?, ?) ON CONFLICT(ticker) DO UPDATE SET price = excluded.price");
  const holIns = db.prepare("INSERT OR IGNORE INTO holidays (date) VALUES (?)");
  const debIns = db.prepare("INSERT OR IGNORE INTO debut (ticker) VALUES (?)");

  db.transaction(() => {
    setMeta(db, "finedgeLastSuccess", s.finedgeLastSuccess);
    setMeta(db, "earningsLastSuccess", s.earningsLastSuccess);

    if (s.holidays) {
      db.prepare("DELETE FROM holidays").run();
      for (const d of s.holidays.data) holIns.run(d);
      setMeta(db, "holidaysAt", s.holidays.at);
    }
    if (s.debut) {
      db.prepare("DELETE FROM debut").run();
      for (const t of s.debut.data) debIns.run(t);
      setMeta(db, "debutAt", s.debut.at);
    }
    if (s.universe) {
      for (const [ticker, u] of s.universe.data) uniIns.run(ticker, u.name, u.nse, u.bse);
      setMeta(db, "universeAt", s.universe.at);
    }
    if (s.ltp) {
      for (const [ticker, price] of s.ltp.data) ltpIns.run(ticker, price);
      setMeta(db, "ltpAt", s.ltp.at);
    }
    for (const [ticker, e] of s.symbols) {
      symIns.run({
        ...e.data,
        ticker,
        fetchedAt: Math.max(e.profileAt, e.quoteAt),
        profileAt: e.profileAt,
        quoteAt: e.quoteAt,
        peDate: e.peDate,
      });
    }
    for (const ev of s.events) evIns.run(ev.ticker, ev.quarter, ev.earnDate, ev.concallDatetime);
    for (const [q, at] of s.eventQuarters) eqIns.run(q, at);
    for (const [q, h] of s.quarters) {
      qIns.run(q, h.at, h.loaded, h.total, h.capped ? 1 : 0, h.deepDone ? 1 : 0);
      for (const t of h.chosen) qcIns.run(q, t);
    }
  })();
}

// ---------- read ----------

export function loadAll(): DbSnapshot | null {
  const db = getDb();
  const hasAny = db.prepare("SELECT COUNT(*) n FROM meta").get() as { n: number };
  if (!hasAny.n) return null;

  const holidays = (db.prepare("SELECT date FROM holidays").all() as { date: string }[]).map((r) => r.date);
  const holidaysAt = getMetaNum(db, "holidaysAt");
  const universeAt = getMetaNum(db, "universeAt");
  const ltpAt = getMetaNum(db, "ltpAt");
  const debutAt = getMetaNum(db, "debutAt");

  const universe = new Map<string, UniverseEntry>();
  for (const r of db.prepare("SELECT ticker, name, nse, bse FROM universe").all() as {
    ticker: string; name: string; nse: string | null; bse: string | null;
  }[]) {
    universe.set(r.ticker, { name: r.name, nse: r.nse, bse: r.bse });
  }

  const ltp = new Map<string, number>();
  for (const r of db.prepare("SELECT ticker, price FROM ltp").all() as { ticker: string; price: number }[]) {
    ltp.set(r.ticker, r.price);
  }

  const debut = new Set<string>(
    (db.prepare("SELECT ticker FROM debut").all() as { ticker: string }[]).map((r) => r.ticker)
  );

  const symbols = new Map<string, SymbolEntry>();
  for (const r of db.prepare("SELECT * FROM symbols").all() as Record<string, never>[]) {
    const row = r as unknown as {
      ticker: string; company_name: string; exchange: Symbol["exchange"]; nse_code: string | null;
      bse_code: string | null; sector: string; industry: string; mcap: number; pe: number | null;
      ltp: number | null; fetch_timestamp: string; fetched_at: number;
      profile_at: number; quote_at: number; pe_date: string | null;
    };
    symbols.set(row.ticker, {
      profileAt: row.profile_at,
      quoteAt: row.quote_at,
      peDate: row.pe_date,
      data: {
        ticker: row.ticker,
        companyName: row.company_name,
        exchange: row.exchange,
        nseCode: row.nse_code,
        bseCode: row.bse_code,
        sector: row.sector,
        industry: row.industry,
        mCap: row.mcap,
        pe: row.pe,
        ltp: row.ltp,
        fetchTimestamp: row.fetch_timestamp,
      },
    });
  }

  const events: EarningsEvent[] = (
    db.prepare("SELECT ticker, quarter, earn_date, concall_datetime FROM events").all() as {
      ticker: string; quarter: Quarter; earn_date: string | null; concall_datetime: string | null;
    }[]
  ).map((r) => ({ ticker: r.ticker, quarter: r.quarter, earnDate: r.earn_date, concallDatetime: r.concall_datetime }));

  const eventQuarters = new Map<Quarter, number>();
  for (const r of db.prepare("SELECT quarter, fetched_at FROM event_quarters").all() as { quarter: Quarter; fetched_at: number }[]) {
    eventQuarters.set(r.quarter, r.fetched_at);
  }

  const eventTimes = new Map<string, EventTimes>();
  for (const r of db.prepare("SELECT ticker, quarter, earn, concall, checked_date FROM event_times").all() as {
    ticker: string; quarter: string; earn: string | null; concall: string | null; checked_date: string | null;
  }[]) {
    eventTimes.set(`${r.ticker}|${r.quarter}`, { earn: r.earn, concall: r.concall, checkedDate: r.checked_date });
  }

  const histories = new Map<string, { data: PriceHistory; at: number }>();
  const priceMeta = new Map<string, number>();
  for (const r of db.prepare("SELECT ticker, fetched_at FROM price_meta").all() as { ticker: string; fetched_at: number }[]) {
    priceMeta.set(r.ticker, r.fetched_at);
  }
  for (const r of db.prepare("SELECT ticker, date, close FROM prices").all() as { ticker: string; date: string; close: number }[]) {
    let h = histories.get(r.ticker);
    if (!h) {
      h = { data: { ticker: r.ticker, closes: {} }, at: priceMeta.get(r.ticker) ?? 0 };
      histories.set(r.ticker, h);
    }
    h.data.closes[r.date] = r.close;
  }

  const quarters = new Map<Quarter, QuarterHydration>();
  const chosenByQ = new Map<string, Set<string>>();
  for (const r of db.prepare("SELECT quarter, ticker FROM quarter_chosen").all() as { quarter: string; ticker: string }[]) {
    let set = chosenByQ.get(r.quarter);
    if (!set) chosenByQ.set(r.quarter, (set = new Set()));
    set.add(r.ticker);
  }
  for (const r of db.prepare("SELECT * FROM quarters").all() as {
    quarter: Quarter; fetched_at: number; loaded: number; total: number; capped: number; deep_done: number;
  }[]) {
    quarters.set(r.quarter, {
      at: r.fetched_at,
      loaded: r.loaded,
      total: r.total,
      capped: !!r.capped,
      chosen: chosenByQ.get(r.quarter) ?? new Set(),
      deepDone: !!r.deep_done,
    });
  }

  return {
    finedgeLastSuccess: getMetaNum(db, "finedgeLastSuccess"),
    earningsLastSuccess: getMetaNum(db, "earningsLastSuccess"),
    holidays: holidaysAt != null ? { data: holidays, at: holidaysAt } : null,
    universe: universeAt != null ? { data: universe, at: universeAt } : null,
    ltp: ltpAt != null ? { data: ltp, at: ltpAt } : null,
    debut: debutAt != null ? { data: debut, at: debutAt } : null,
    events,
    eventQuarters,
    symbols,
    histories,
    eventTimes,
    quarters,
  };
}

// Force a re-ingest. `hard` also drops the expensive immutable tables (prices +
// PDF-parsed event_times) — only for a genuine "the data is wrong" reset, since
// refilling them costs thousands of API calls and ~140 PDF downloads per quarter.
export function reset(hard = false): void {
  const db = getDb();
  db.transaction(() => {
    for (const t of ["meta", "symbols", "events", "event_quarters", "quarters", "quarter_chosen", "holidays", "debut", "universe", "ltp"]) {
      db.prepare(`DELETE FROM ${t}`).run();
    }
    if (hard) {
      db.prepare("DELETE FROM prices").run();
      db.prepare("DELETE FROM price_meta").run();
      db.prepare("DELETE FROM event_times").run();
      db.prepare("DELETE FROM pdf_cache").run();
    }
  })();
}
