// One-time migration: .pcd-cache/store.json -> .pcd-cache/store.db
//
// The JSON cache holds data that costs real API budget to rebuild (PDF-parsed
// concall slots, price histories), so we carry it into SQLite rather than let
// the first DB boot re-fetch everything. Safe to re-run: every write upserts.
//
//   node scripts/import-json-cache.mjs

import Database from "better-sqlite3";
import { existsSync, readFileSync } from "fs";
import path from "path";

const DIR = path.join(process.cwd(), ".pcd-cache");
const JSON_FILE = path.join(DIR, "store.json");
const DB_FILE = path.join(DIR, "store.db");

if (!existsSync(JSON_FILE)) {
  console.log("no store.json — nothing to migrate");
  process.exit(0);
}

const s = JSON.parse(readFileSync(JSON_FILE, "utf8"));
if (s.v !== 3) {
  console.error(`store.json is v${s.v}; this importer expects v3`);
  process.exit(1);
}

const db = new Database(DB_FILE);
db.pragma("journal_mode = WAL");

// Mirrors the DDL in lib/data/db.ts.
db.exec(`
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS symbols (ticker TEXT PRIMARY KEY, company_name TEXT NOT NULL, exchange TEXT NOT NULL, nse_code TEXT, bse_code TEXT, sector TEXT NOT NULL, industry TEXT NOT NULL, mcap REAL NOT NULL, pe REAL, ltp REAL, fetch_timestamp TEXT NOT NULL, fetched_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (ticker TEXT NOT NULL, quarter TEXT NOT NULL, earn_date TEXT, concall_datetime TEXT, PRIMARY KEY (ticker, quarter));
CREATE TABLE IF NOT EXISTS event_quarters (quarter TEXT PRIMARY KEY, fetched_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS event_times (ticker TEXT NOT NULL, quarter TEXT NOT NULL, earn TEXT, concall TEXT, PRIMARY KEY (ticker, quarter));
CREATE TABLE IF NOT EXISTS prices (ticker TEXT NOT NULL, date TEXT NOT NULL, close REAL NOT NULL, PRIMARY KEY (ticker, date));
CREATE TABLE IF NOT EXISTS price_meta (ticker TEXT PRIMARY KEY, fetched_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS quarters (quarter TEXT PRIMARY KEY, fetched_at INTEGER NOT NULL, loaded INTEGER NOT NULL, total INTEGER NOT NULL, capped INTEGER NOT NULL, deep_done INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS quarter_chosen (quarter TEXT NOT NULL, ticker TEXT NOT NULL, PRIMARY KEY (quarter, ticker));
CREATE TABLE IF NOT EXISTS holidays (date TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS debut (ticker TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS universe (ticker TEXT PRIMARY KEY, name TEXT NOT NULL, nse TEXT, bse TEXT);
CREATE TABLE IF NOT EXISTS ltp (ticker TEXT PRIMARY KEY, price REAL NOT NULL);
CREATE INDEX IF NOT EXISTS idx_events_quarter ON events (quarter);
CREATE INDEX IF NOT EXISTS idx_prices_ticker ON prices (ticker);
`);
db.pragma("user_version = 1");

const savedAt = s.savedAt ?? Date.now();
const meta = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
const sym = db.prepare(`INSERT INTO symbols VALUES (@ticker,@companyName,@exchange,@nseCode,@bseCode,@sector,@industry,@mCap,@pe,@ltp,@fetchTimestamp,@at)
  ON CONFLICT(ticker) DO UPDATE SET company_name=excluded.company_name, exchange=excluded.exchange, nse_code=excluded.nse_code,
  bse_code=excluded.bse_code, sector=excluded.sector, industry=excluded.industry, mcap=excluded.mcap,
  pe=COALESCE(excluded.pe,symbols.pe), ltp=excluded.ltp, fetch_timestamp=excluded.fetch_timestamp, fetched_at=excluded.fetched_at`);
const ev = db.prepare("INSERT INTO events VALUES (?,?,?,?) ON CONFLICT(ticker,quarter) DO UPDATE SET earn_date=excluded.earn_date, concall_datetime=excluded.concall_datetime");
const eq = db.prepare("INSERT INTO event_quarters VALUES (?,?) ON CONFLICT(quarter) DO UPDATE SET fetched_at=excluded.fetched_at");
const et = db.prepare(`INSERT INTO event_times VALUES (?,?,?,?) ON CONFLICT(ticker,quarter) DO UPDATE SET
  earn=COALESCE(excluded.earn,event_times.earn), concall=COALESCE(excluded.concall,event_times.concall)`);
const px = db.prepare("INSERT INTO prices VALUES (?,?,?) ON CONFLICT(ticker,date) DO UPDATE SET close=excluded.close");
const pxm = db.prepare("INSERT INTO price_meta VALUES (?,?) ON CONFLICT(ticker) DO UPDATE SET fetched_at=excluded.fetched_at");
const qtr = db.prepare(`INSERT INTO quarters VALUES (?,?,?,?,?,?) ON CONFLICT(quarter) DO UPDATE SET fetched_at=excluded.fetched_at,
  loaded=excluded.loaded, total=excluded.total, capped=excluded.capped, deep_done=excluded.deep_done`);
const qc = db.prepare("INSERT OR IGNORE INTO quarter_chosen VALUES (?,?)");
const uni = db.prepare("INSERT INTO universe VALUES (?,?,?,?) ON CONFLICT(ticker) DO UPDATE SET name=excluded.name, nse=excluded.nse, bse=excluded.bse");
const ltp = db.prepare("INSERT INTO ltp VALUES (?,?) ON CONFLICT(ticker) DO UPDATE SET price=excluded.price");
const hol = db.prepare("INSERT OR IGNORE INTO holidays VALUES (?)");
const deb = db.prepare("INSERT OR IGNORE INTO debut VALUES (?)");

let priceRows = 0;

db.transaction(() => {
  meta.run("finedgeLastSuccess", String(s.finedgeLastSuccess ?? savedAt));
  meta.run("earningsLastSuccess", String(s.earningsLastSuccess ?? savedAt));
  meta.run("holidaysAt", String(savedAt));
  meta.run("universeAt", String(savedAt));
  meta.run("ltpAt", String(savedAt));
  meta.run("debutAt", String(savedAt));

  for (const d of s.holidays ?? []) hol.run(d);
  for (const t of s.debut ?? []) deb.run(t);
  for (const [ticker, u] of s.universe ?? []) uni.run(ticker, u.name, u.nse ?? null, u.bse ?? null);
  for (const [ticker, price] of s.ltp ?? []) ltp.run(ticker, price);

  for (const [ticker, slice] of s.symbols ?? []) {
    const d = slice.data;
    sym.run({
      ticker, companyName: d.companyName, exchange: d.exchange, nseCode: d.nseCode ?? null,
      bseCode: d.bseCode ?? null, sector: d.sector, industry: d.industry ?? "", mCap: d.mCap ?? 0,
      pe: d.pe ?? null, ltp: d.ltp ?? null, fetchTimestamp: d.fetchTimestamp, at: slice.at ?? 0,
    });
  }

  for (const e of s.events ?? []) ev.run(e.ticker, e.quarter, e.earnDate ?? null, e.concallDatetime ?? null);
  for (const [q, at] of s.eventQuarters ?? []) eq.run(q, at);
  for (const [key, t] of s.eventTimes ?? []) {
    const [ticker, quarter] = key.split("|");
    et.run(ticker, quarter, t.earn ?? null, t.concall ?? null);
  }
  for (const [ticker, closes, at] of s.histories ?? []) {
    for (const [date, close] of Object.entries(closes)) { px.run(ticker, date, close); priceRows++; }
    pxm.run(ticker, at ?? savedAt);
  }
  for (const [q, h] of s.quarters ?? []) {
    qtr.run(q, h.at, h.loaded, h.total, h.capped ? 1 : 0, h.deepDone ? 1 : 0);
    for (const t of h.chosen ?? []) qc.run(q, t);
  }
})();

const n = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
console.log("migrated into store.db:");
for (const t of ["symbols", "events", "event_times", "prices", "quarters", "quarter_chosen", "holidays", "debut", "ltp"]) {
  console.log(`  ${t.padEnd(15)} ${n(t)}`);
}
console.log(`\nconcall times preserved: ${db.prepare("SELECT COUNT(*) c FROM event_times WHERE concall IS NOT NULL").get().c}`);
console.log(`price rows: ${priceRows}`);
db.close();
