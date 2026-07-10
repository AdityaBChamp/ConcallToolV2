# Post-Concall Announcement Drift Dashboard

Tracks how NSE/BSE-listed stocks move after their quarterly earnings concalls —
1-day, 2-day, and 3-day post-concall price drift, plus the earnings-day reaction.

Built with **Next.js 14 (App Router) + TypeScript + Tailwind**, an **in-memory**
data layer (no external DB needed), and a typed **Finedge API** client with a
realistic **mock-data fallback** so it runs with zero credentials.

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
```

With no API key it serves a deterministic mock dataset (labelled **MOCK DATA** in
the header). To use live data, copy `.env.local.example` to `.env.local` and set:

```
FINEDGE_API_KEY=your_key_here   # from https://data.finedgeapi.com (Profile > API keys)
```

Restart the dev server. The app then ingests real symbols, company profiles,
earnings dates, holidays, and historical prices from Finedge, and current LTP
from the Internal Prices API.

## Data sources

| Source | Base | Used for |
|--------|------|----------|
| Finedge | `https://data.finedgeapi.com` (auth: `?token=`) | symbols, profile+MCap+sector, daily quotes (drift), results calendar, holidays |
| Internal Prices | `http://<internal-prices-host>/prices/all` | current LTP + NSE/BSE codes |
| BSE proxy (optional) | `./bse-proxy` (`localhost:3001`) | on-demand live BSE quotes |

> Note: Finedge's `results-calendar` returns a result date only (no concall time
> or quarter). The app derives the fiscal quarter from the date and uses the
> result date as the concall anchor; the time column shows `—` for live data.

## Architecture

```
app/
  page.tsx                 # main dashboard (client orchestrator)
  api/{events,status,sectors,quarters,refresh}/route.ts
components/dashboard/       # Header, FiltersBar, DataTable, StatusIndicators
components/shared/          # DriftCell, Badges
lib/
  api/                      # finedge.ts, internal-prices.ts (typed clients)
  data/                     # store.ts (in-memory singleton), mock.ts
  utils/                    # drift-calculator, trading-days, quarter-utils, formatters, market-status
  client/                   # filters, columns, csv (browser-side logic)
hooks/                      # useLocalStorage
```

### Caching & live ingestion (`lib/data/store.ts`)

Per-category in-memory TTL cache (matches the spec):

| Data | TTL |
|------|-----|
| Symbols + profiles + MCap | 24h |
| Earnings calendar (events) | 1h |
| Historical prices | 24h (lazy, per symbol) |
| LTP | 1min |
| Holidays | 7d |
| Drift | recomputed per request from cached prices |

Because a full earnings season has **thousands** of reporting companies
(Q4FY26 ≈ 4,558), profiles/prices are hydrated **lazily per selected quarter**:

1. **Bulk-quote** every reporting ticker via `GET /api/v1/quote` (100/call) to get
   market cap + LTP cheaply — a few calls instead of hundreds.
2. Keep the **top `FINEDGE_MAX_SYMBOLS` by market cap** (garbage caps > ₹25 lakh cr
   are discarded).
3. Fetch **company profiles** (name/sector) for those.
4. Fetch **price history only for stocks that have already reported**
   (`earn date ≤ today`) — future reporters have no drift yet, so their heavy
   `daily-quotes` call is skipped.

First load per quarter is then cached 24h. The Finedge client retries transient
`429/503`/timeouts with exponential backoff (the API returns 503 under concurrent
load). Drift is computed from the price history's own trading days, so an
incomplete holiday calendar can't drop a valid baseline.

## Features (main dashboard)

- Quarter selector (Q1FY27 default + 4 preceding), persisted
- Drift: Δ earn, and Δ call 1D/2D/3D vs the last close before the concall
- Debut detection (no earnings in the prior 4 quarters) + Include/Exclude/Only
- Filters: date range (Today/Tomorrow/Yesterday/Next 7/Last 7/Custom), movement
  (gainers/losers), sector, MCap range, ticker/company search (debounced)
- Column sort (asc → desc → clear), column visibility, Comfy/Compact, dark mode
- CSV export of the current view, TradingView deep links, Fresh/Stale + Open/Closed
- All view prefs persisted in `localStorage` (`pcd.*`)

## Additional pages

- `/leaderboard` — top 10 / bottom 10 by 3-day post-concall drift (per quarter)
- `/upcoming` — future concalls across quarters, nearest first, with live countdowns
- `/reports` — sector-wise averages (Δ earn / 1D / 3D), best & worst per sector, summary tiles
- `/stock/[symbol]` — one stock's profile + its concall drift history across quarters

A `NavTabs` bar links every page; `/api/upcoming` and `/api/stock/[symbol]` back
the cross-quarter views.
```
