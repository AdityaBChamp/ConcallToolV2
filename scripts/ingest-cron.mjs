// Standalone ingest scheduler: POSTs /api/ingest on an interval.
//
// Deliberately a separate process that talks HTTP rather than importing the
// store: it can't be bundled into an edge runtime, it can't accidentally be
// pulled into the request path, and it can be replaced by a real cron / Task
// Scheduler entry with zero code change (the endpoint is the contract).
//
//   node scripts/ingest-cron.mjs                     # loop on INGEST_INTERVAL_MS
//   node scripts/ingest-cron.mjs --once              # single run, exits
//   node scripts/ingest-cron.mjs --once Q4FY26       # specific quarters
//
// Env: INGEST_TOKEN (required), PCD_BASE_URL (default http://localhost:3000),
//      INGEST_INTERVAL_MS (default 900000 = 15min)

import { readFileSync, existsSync } from "fs";

// Minimal .env.local reader — this script runs outside Next, so nothing loads it.
function loadEnv() {
  if (!existsSync(".env.local")) return;
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "").trim();
  }
}
loadEnv();

const BASE = process.env.PCD_BASE_URL || "http://localhost:3000";
const TOKEN = process.env.INGEST_TOKEN;
const INTERVAL = Number(process.env.INGEST_INTERVAL_MS) || 15 * 60 * 1000;

if (!TOKEN) {
  console.error("INGEST_TOKEN is not set (add it to .env.local). Refusing to run.");
  process.exit(1);
}

const args = process.argv.slice(2);
const once = args.includes("--once");
const quarters = args.filter((a) => /^Q[1-4]FY\d{2}$/.test(a));

const url = () => {
  const u = new URL("/api/ingest", BASE);
  u.searchParams.set("token", TOKEN);
  for (const q of quarters) u.searchParams.append("quarter", q);
  return u.toString();
};

const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);

async function runOnce() {
  const t0 = Date.now();
  try {
    const res = await fetch(url(), { method: "POST" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`[${stamp()}] ingest FAILED http ${res.status}: ${body.error ?? "(no body)"}`);
      return false;
    }
    const q = (body.quarters ?? []).map((x) => `${x.quarter}:${x.loaded}/${x.total}`).join(" ");
    const top = Object.entries(body.calls?.byEndpoint ?? {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k, v]) => `${k}=${v}`)
      .join(" ");
    console.log(
      `[${stamp()}] ingest ok in ${body.durationMs}ms | ${body.calls?.total ?? 0} calls (${body.calls?.attempts ?? 0} attempts) | ${q}${top ? " | " + top : ""}`
    );
    return true;
  } catch (e) {
    console.error(`[${stamp()}] ingest threw after ${Date.now() - t0}ms:`, e.message);
    return false;
  }
}

if (once) {
  const ok = await runOnce();
  process.exit(ok ? 0 : 1);
}

console.log(`[${stamp()}] ingest cron -> ${BASE}, every ${Math.round(INTERVAL / 1000)}s${quarters.length ? ` (quarters: ${quarters.join(",")})` : ""}`);
await runOnce();
// Fixed delay between runs, not a fixed rate: a slow ingest must never overlap
// the next one, which would double the outbound load exactly when it's struggling.
for (;;) {
  await new Promise((r) => setTimeout(r, INTERVAL));
  await runOnce();
}
