# Post-Concall Announcement Drift Dashboard - Complete Build Prompt

## Project Overview

Build a production-ready **Post-Concall Announcement Drift Dashboard** - a stock market analytics tool that tracks how NSE/BSE listed stocks move after their quarterly earnings announcements and conference calls.

**Live Demo Reference:** https://earnings-concall-drift.srv1105540.hstgr.cloud

---

## Tech Stack

- **Frontend:** Next.js 14 (App Router) + TypeScript + Tailwind CSS + shadcn/ui
- **Backend:** Next.js API Routes
- **Database:** PostgreSQL with Prisma ORM
- **Caching:** Redis (or in-memory for MVP)
- **State Management:** Zustand or React Query

---

## APIs to Integrate

### 1. Finedge API (Primary Data Source)
**Base URL:** `https://www.finedgeapi.com/api/v1`

| Endpoint | Purpose | Cache TTL |
|----------|---------|-----------|
| `GET /stock-symbols` | All stock symbols | 24h |
| `GET /company-profile/{symbol}` | Company name, industry | 24h |
| `GET /basic-financials/{symbol}` | Market Cap | 24h |
| `GET /daily-quotes/{symbol}` | Historical prices (for 1D, 2D, 3D drift) | 24h |
| `GET /results-calendar` | Earnings/Results dates | 15min |
| `GET /holidays-calendar` | Trading holidays | 7 days |

### 2. Sector Rotation API (Sector & Symbol Mapping)
**Base URL:** `http://<sector-rotation-host>/api/v1`

| Endpoint | Purpose | Cache TTL |
|----------|---------|-----------|
| `GET /stocks/lookup?nse={TICKER}` | Get sector, BSE code, company details | 24h |
| `GET /stocks/lookup?bse={CODE}` | Lookup by BSE code | 24h |
| `GET /stocks/lookup?name={NAME}` | Lookup by company name | 24h |

**Sample Response:**
```json
{
  "nse_code": "RELIANCE",
  "bse_code": "500325",
  "company_name": "Reliance Industries Ltd",
  "sector": "Oil & Gas",
  "industry": "Refineries"
}
```

### 3. Internal Prices API (LTP - Delayed ~15min)
**Base URL:** `http://<internal-prices-host>`

| Endpoint | Purpose | Cache TTL |
|----------|---------|-----------|
| `GET /prices/all` | All stocks LTP | 1min (market hours) |

**Sample Response:**
```json
[
  { "nse_code": "RELIANCE", "bse_code": "500325", "last_price": 2920.50 },
  { "nse_code": "BLUEDART", "bse_code": "526612", "last_price": 4861.5 }
]
```

### 4. BSE Proxy (Real-time LTP - On Demand)
**Base URL:** `http://localhost:3001` (local proxy to bypass CORS)

| Endpoint | Purpose | Cache TTL |
|----------|---------|-----------|
| `GET /api/quote-details/{bseCode}` | Live price for single stock | 10s |
| `POST /api/quotes/bulk` | Live prices for multiple stocks | 10s |

### 5. Screener.in (Upcoming Concalls - Backup)
**URL:** `https://www.screener.in/concalls/upcoming/`
- Scrape or use as reference for upcoming concalls

---

## Database Schema

```sql
-- Master stock data (refreshed daily)
CREATE TABLE stocks (
  id SERIAL PRIMARY KEY,
  nse_code VARCHAR(20) UNIQUE,
  bse_code VARCHAR(20),
  company_name VARCHAR(200),
  sector VARCHAR(100),
  industry VARCHAR(100),
  mcap DECIMAL(15,2),
  is_debut BOOLEAN DEFAULT FALSE,
  first_earnings_quarter VARCHAR(10),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Earnings calendar
CREATE TABLE earnings_calendar (
  id SERIAL PRIMARY KEY,
  nse_code VARCHAR(20) REFERENCES stocks(nse_code),
  quarter VARCHAR(10), -- Q1FY27, Q4FY26, etc.
  earnings_date TIMESTAMP,
  concall_date TIMESTAMP,
  source VARCHAR(20), -- 'finedge', 'screener'
  created_at TIMESTAMP DEFAULT NOW()
);

-- Historical prices (lazy loaded)
CREATE TABLE historical_prices (
  id SERIAL PRIMARY KEY,
  nse_code VARCHAR(20),
  date DATE,
  open DECIMAL(10,2),
  high DECIMAL(10,2),
  low DECIMAL(10,2),
  close DECIMAL(10,2),
  volume BIGINT,
  UNIQUE(nse_code, date)
);

-- Pre-calculated drift values
CREATE TABLE drift_cache (
  id SERIAL PRIMARY KEY,
  nse_code VARCHAR(20),
  quarter VARCHAR(10),
  earnings_date DATE,
  baseline_price DECIMAL(10,2),
  delta_earn DECIMAL(6,2), -- % change on earnings day
  delta_1d DECIMAL(6,2),   -- % change after 1 trading day
  delta_2d DECIMAL(6,2),   -- % change after 2 trading days
  delta_3d DECIMAL(6,2),   -- % change after 3 trading days
  calculated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(nse_code, quarter)
);

-- LTP cache (updated every minute during market hours)
CREATE TABLE ltp_cache (
  nse_code VARCHAR(20) PRIMARY KEY,
  ltp DECIMAL(10,2),
  updated_at TIMESTAMP
);

-- Trading holidays
CREATE TABLE holidays (
  date DATE PRIMARY KEY,
  description VARCHAR(100)
);
```

---

## Frontend Components

### 1. Header Component
```
┌─────────────────────────────────────────────────────────────────────────────┐
│  Post-Concall Announcement Drift                                            │
│  NSE · BSE  HOW STOCKS MOVE AFTER EARNINGS CONCALLS  EST. 2026             │
│                                                                             │
│  [Q1FY27 ▼]  [COMFY] [COMPACT]  [COLUMNS ▼]  [↓CSV]  [☀Dark]               │
│                                                                             │
│  ● FEED: FRESH   MARKET: CLOSED   Wednesday, 08-Jul-2026 · 19:58:34 IST    │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 2. Filter Bar Component
```
┌─────────────────────────────────────────────────────────────────────────────┐
│  [ALL] [↑TOP GAINERS] [↓TOP LOSERS]  │  Yesterday  Today  Tomorrow         │
│                                       │  Next 7 days  Last 7 days  Custom   │
│                                                                             │
│  [Sectors... ▼]   MCap: [──●────────] 21 Cr - 11.81L Cr                    │
│                                                                             │
│  [🔍 Search ticker or company...]                                           │
│                                                                             │
│  [DEBUT: Include ▼]  [VIEW: Earnings ▼]                                    │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 3. Summary Bar
```
EVENTS SCHEDULED · 2026-07-07   13 OF 13 STOCKS · 13 WITH BASELINE
```

### 4. Main Data Table
```
┌────────┬─────────────────────┬─────────────────────┬─────────┬─────────┬─────────────────┬─────────┬─────────────────┬──────────────────────┐
│        │ Ticker              │ Company             │ Sec     │ MCap    │ LTP             │ Earn    │ Δ earn          │ Concall              │
│        │                     │                     │         │         │                 │         │                 │                      │
├────────┼─────────────────────┼─────────────────────┼─────────┼─────────┼─────────────────┼─────────┼─────────────────┼──────────────────────┤
│   ←    │ AMAGI              │ AMAGI               │ IT:Prod │ 12.0K Cr│ 573.30          │ 20-May  │ ▲+37.7%         │ 07-Jul-2026          │
│  DEBUT │                     │                     │   Ⓜ    │         │                 │ 9:47 AM │                 │ 3:30 PM              │
├────────┼─────────────────────┼─────────────────────┼─────────┼─────────┼─────────────────┼─────────┼─────────────────┼──────────────────────┤
│   ←    │ CGCL               │ CGCL                │ Finance │ 23.0K Cr│ 237.06          │ 30-May  │ ▲+27.3%         │ 08-Jul-2026          │
│        │                     │                     │ Gold Ⓜ │         │                 │ 8:02 PM │                 │ 3:00 PM              │
└────────┴─────────────────────┴─────────────────────┴─────────┴─────────┴─────────────────┴─────────┴─────────────────┴──────────────────────┘

Continue with columns: Δ call (showing 1D, 2D, 3D)
```

### 5. Additional Table Columns for 1D, 2D, 3D
```
┌──────────────────────────────────────┐
│ Δ call                               │
│  1D      │   2D     │   3D           │
├──────────┼──────────┼────────────────┤
│ +7.6%    │  +8.2%   │  +9.1%         │
│ +0.0%    │  -1.2%   │  +2.3%         │
│ TBD      │  TBD     │  TBD           │
└──────────┴──────────┴────────────────┘
```

### 6. Leaderboard Panel (Collapsible)
```
┌─────────────────────────────────────────────────────────────────┐
│  🏆 LEADERBOARD - 3D Movement                                   │
├─────────────────────────────────────────────────────────────────┤
│  TOP GAINERS (+3D)              │  TOP LOSERS (-3D)             │
│  1. AMAGI      +45.2%           │  1. NIRLON     -18.5%         │
│  2. SETL       +38.7%           │  2. AWFIS      -15.2%         │
│  3. CGCL       +27.3%           │  3. TCIEXP     -9.0%          │
│  4. GIPCL      +18.9%           │  4. GATEWAY    -6.1%          │
│  5. ROLEEXRING +12.4%           │  5. PGHL       -4.8%          │
└─────────────────────────────────────────────────────────────────┘
```

### 7. Advanced View Panel (Reports/Summary/Analysis)
```
┌─────────────────────────────────────────────────────────────────┐
│  📊 ADVANCED VIEW                                    [×]        │
├─────────────────────────────────────────────────────────────────┤
│  [Reports] [Summary] [Analysis] [Score]                         │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  SUMMARY - Q1FY27                                               │
│  ─────────────────                                              │
│  Total Stocks: 1091                                             │
│  With Results: 856                                              │
│  Positive 3D Drift: 523 (61%)                                   │
│  Negative 3D Drift: 333 (39%)                                   │
│  Average 3D Drift: +4.2%                                        │
│                                                                 │
│  SECTOR PERFORMANCE                                             │
│  ─────────────────                                              │
│  IT: +8.7% avg                                                  │
│  Finance: +5.2% avg                                             │
│  Energy: -2.1% avg                                              │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## Core Features to Implement

### 1. Drift Calculation (1D, 2D, 3D)

```typescript
interface DriftCalculation {
  baselinePrice: number;      // Close price on day before earnings
  deltaEarn: number | null;   // % change on earnings day
  delta1D: number | null;     // % change after 1 trading day
  delta2D: number | null;     // % change after 2 trading days
  delta3D: number | null;     // % change after 3 trading days
}

function calculateDrift(
  baselinePrice: number,
  historicalPrices: { date: string; close: number }[],
  earningsDate: Date,
  holidays: Date[]
): DriftCalculation {
  // Skip weekends and holidays when counting trading days
  // Day 0 = earnings day
  // Day 1 = first trading day after earnings
  // Day 2 = second trading day after earnings
  // Day 3 = third trading day after earnings
}
```

### 2. Debut Detection

```typescript
// A stock is "DEBUT" if:
// 1. This is their first earnings report ever, OR
// 2. No earnings data exists for previous 4 quarters

function isDebutStock(
  nseCode: string,
  currentQuarter: string, // "Q1FY27"
  earningsHistory: { quarter: string }[]
): boolean {
  const previousQuarters = getPreviousFourQuarters(currentQuarter);
  // ["Q4FY26", "Q3FY26", "Q2FY26", "Q1FY26"]
  
  return !earningsHistory.some(e => previousQuarters.includes(e.quarter));
}
```

### 3. View Modes

| View | Description |
|------|-------------|
| **Earnings View** | Show stocks with past earnings (drift calculated) |
| **Upcoming Results View** | Show stocks with scheduled earnings dates |
| **Upcoming Concalls View** | Show stocks with scheduled concall times |

### 4. Filters

| Filter | Options |
|--------|---------|
| Quarter | Q1FY27 (default), Q4FY26, Q3FY26, Q2FY26, Q1FY26 |
| Movement | ALL, TOP GAINERS (positive drift), TOP LOSERS (negative drift) |
| Date Range | ALL, Yesterday, Today, Tomorrow, Next 7 days, Last 7 days, Custom |
| Sector | All sectors, IT, Finance, Energy, etc. (from Sector Rotation API) |
| Market Cap | Range slider (21 Cr - 11.81L Cr) |
| Debut | Include, Exclude, Only |
| Search | Ticker or company name |

### 5. Sorting

- Click column header to sort ascending
- Click again for descending
- Click again to clear sort
- Default sort: Earnings date (upcoming first)

### 6. Column Visibility

User can show/hide columns:
- Ticker (always visible)
- Company
- Sector
- MCap
- LTP
- Earnings Date
- Δ Earn
- Concall Date
- Δ 1D
- Δ 2D
- Δ 3D

### 7. Row Density

| Mode | Row Height |
|------|------------|
| COMFY | 56px |
| COMPACT | 36px |

---

## API Optimization Strategy

### Caching Rules

```typescript
const CACHE_CONFIG = {
  // Static data - refresh daily at 6 AM
  symbols: { ttl: '24h', refreshAt: '06:00' },
  companyProfiles: { ttl: '24h', refreshAt: '06:00' },
  sectors: { ttl: '24h', refreshAt: '06:00' },
  mcap: { ttl: '24h', refreshAt: '06:00' },
  holidays: { ttl: '7d', refreshAt: 'Monday 06:00' },
  
  // Dynamic data - refresh periodically
  earningsCalendar: { ttl: '15m' },
  ltpAll: { ttl: '1m', onlyDuringMarketHours: true },
  
  // On-demand data - fetch when needed
  historicalPrices: { ttl: '24h', fetchOnDemand: true },
  liveLtp: { ttl: '10s', fetchOnDemand: true },
};
```

### Data Loading Strategy

```
Page Load:
├── 1. Load from cache/DB (instant)
│   ├── Symbols list
│   ├── Company profiles
│   ├── Sectors
│   ├── MCap values
│   ├── Earnings calendar
│   └── Pre-calculated drift values
│
├── 2. Background refresh (if stale)
│   ├── Check LTP cache age
│   └── Refresh if > 1 minute old
│
└── 3. On-demand (user action)
    ├── Click stock → fetch live LTP
    └── Click stock without drift → calculate drift
```

---

## File Structure

```
internship-project-1/
├── .env.local                    # API keys, DB URL
├── package.json
├── prisma/
│   └── schema.prisma            # Database schema
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx             # Main dashboard
│   │   ├── api/
│   │   │   ├── stocks/
│   │   │   │   └── route.ts     # GET stocks with filters
│   │   │   ├── drift/
│   │   │   │   └── [symbol]/route.ts  # Calculate drift
│   │   │   ├── ltp/
│   │   │   │   └── route.ts     # Get LTP (cached)
│   │   │   ├── ltp-live/
│   │   │   │   └── route.ts     # Get live LTP (BSE proxy)
│   │   │   ├── earnings/
│   │   │   │   └── route.ts     # Earnings calendar
│   │   │   └── sync/
│   │   │       └── route.ts     # Manual data sync trigger
│   │   └── globals.css
│   ├── components/
│   │   ├── Header.tsx
│   │   ├── FilterBar.tsx
│   │   ├── StockTable.tsx
│   │   ├── StockRow.tsx
│   │   ├── Leaderboard.tsx
│   │   ├── AdvancedView.tsx
│   │   ├── QuarterSelector.tsx
│   │   ├── ViewModeToggle.tsx
│   │   ├── ColumnSelector.tsx
│   │   ├── SearchInput.tsx
│   │   ├── MarketCapSlider.tsx
│   │   ├── SectorDropdown.tsx
│   │   └── DebutBadge.tsx
│   ├── lib/
│   │   ├── api/
│   │   │   ├── finedge.ts       # Finedge API client
│   │   │   ├── sectorRotation.ts # Sector Rotation API client
│   │   │   ├── internalPrices.ts # Internal Prices API client
│   │   │   └── bseProxy.ts      # BSE Proxy client
│   │   ├── db.ts                # Prisma client
│   │   ├── cache.ts             # Redis/memory cache
│   │   ├── drift.ts             # Drift calculation logic
│   │   ├── quarters.ts          # Quarter utilities
│   │   ├── tradingDays.ts       # Trading day calculations
│   │   └── formatters.ts        # Number/date formatters
│   ├── hooks/
│   │   ├── useStocks.ts
│   │   ├── useFilters.ts
│   │   ├── useDrift.ts
│   │   └── useLocalStorage.ts
│   ├── store/
│   │   └── filterStore.ts       # Zustand store for filters
│   └── types/
│       └── index.ts             # TypeScript interfaces
└── bse-proxy/                   # BSE Proxy server (already created)
    ├── server.js
    └── package.json
```

---

## Local Storage Keys

```typescript
const STORAGE_KEYS = {
  quarter: 'pcd.quarter',        // Selected quarter
  viewMode: 'pcd.viewMode',      // 'comfy' | 'compact'
  theme: 'pcd.theme',            // 'light' | 'dark'
  columns: 'pcd.columns',        // Visible columns array
  mcapRange: 'pcd.mcapRange',    // [min, max]
  debutFilter: 'pcd.debut',      // 'include' | 'exclude' | 'only'
};
```

---

## Color Scheme

```css
/* Light Theme */
--bg-primary: #ffffff;
--bg-secondary: #f8f9fa;
--text-primary: #1a1a1a;
--text-secondary: #6b7280;
--accent: #d4a574;          /* Gold/Brown accent */
--positive: #22c55e;        /* Green for gains */
--negative: #ef4444;        /* Red for losses */
--border: #e5e7eb;

/* Dark Theme */
--bg-primary: #1a1a1a;
--bg-secondary: #2d2d2d;
--text-primary: #ffffff;
--text-secondary: #9ca3af;
--accent: #d4a574;
--positive: #4ade80;
--negative: #f87171;
--border: #374151;
```

---

## Implementation Order

### Phase 1: Foundation
1. Set up Next.js project with TypeScript, Tailwind, shadcn/ui
2. Set up Prisma with PostgreSQL
3. Create database schema and migrations
4. Create API client modules for all external APIs

### Phase 2: Data Layer
5. Build data sync service (fetch from APIs → store in DB)
6. Implement caching layer
7. Build drift calculation logic
8. Build trading day calculation (skip holidays/weekends)

### Phase 3: API Routes
9. Create /api/stocks endpoint with filtering
10. Create /api/drift endpoint
11. Create /api/ltp endpoint
12. Create /api/earnings endpoint

### Phase 4: Frontend Core
13. Build Header component
14. Build FilterBar component
15. Build StockTable component
16. Build StockRow component
17. Implement sorting
18. Implement column visibility

### Phase 5: Features
19. Implement 1D, 2D, 3D drift display
20. Implement Debut detection and badge
21. Implement Leaderboard panel
22. Implement Advanced View panel
23. Implement CSV export
24. Implement dark mode

### Phase 6: Polish
25. Optimize API calls
26. Add loading states
27. Add error handling
28. Add responsive design
29. Performance optimization

---

## Key Implementation Notes

1. **Always use Sector Rotation API for sector data** - not Finedge
2. **Internal Prices API is delayed ~15 min** - show "DELAYED" indicator
3. **BSE Proxy for live prices** - only on-demand when user clicks
4. **Calculate drift only for past earnings** - upcoming earnings show "TBD"
5. **Trading days skip weekends and holidays** - use Finedge holidays calendar
6. **Debut = no prior 4 quarters of data** - mark with badge
7. **Default quarter = Q1FY27** - persist user selection
8. **Cache aggressively** - minimize API calls

---

## Testing Checklist

- [ ] Symbols load correctly
- [ ] LTP displays and updates
- [ ] Drift calculation is accurate (1D, 2D, 3D)
- [ ] Debut detection works
- [ ] All filters work correctly
- [ ] Sorting works on all columns
- [ ] Column visibility toggle works
- [ ] View mode toggle works (Comfy/Compact)
- [ ] Dark mode works
- [ ] CSV export works
- [ ] Search works (ticker + company name)
- [ ] Leaderboard shows correct top/bottom stocks
- [ ] Market status indicator is correct
- [ ] Feed freshness indicator is correct
- [ ] TradingView link opens correctly
- [ ] Responsive on mobile

---

Build this dashboard step by step. Ask if you need any clarification on specific components or logic.
