# Technical Design Document

## Overview

The Post-Concall Announcement Drift Dashboard is a web-based stock market analytics application that tracks price movements of NSE/BSE-listed stocks following their quarterly earnings conference calls. The system consists of a React-based frontend dashboard and a Node.js backend service that handles API integrations, data ingestion, caching, and drift calculations.

The architecture follows a clear separation between:
- **Frontend (Dashboard)**: React SPA handling filtering, sorting, display, and user interactions
- **Backend (Ingestion Service)**: Node.js/Express service managing API integrations, data persistence, and drift calculations
- **Data Layer**: In-memory cache with optional persistence for symbol data, earnings calendar, and price history

## Architecture

```mermaid
flowchart TB
    subgraph External APIs
        TIJORI[Tijori API]
        EARNINGS[Earnings Calendar API]
        PRICE[Price History Service]
    end

    subgraph Backend ["Backend (Node.js/Express)"]
        INGESTION[Ingestion Service]
        DRIFT[Drift Calculator]
        CACHE[Data Cache]
        API[REST API]
    end

    subgraph Frontend ["Frontend (React SPA)"]
        DASHBOARD[Dashboard Component]
        FILTER[Filter Engine]
        TABLE[Data Table]
        INDICATORS[Status Indicators]
    end

    TIJORI -->|Symbols, MCap, LTP| INGESTION
    EARNINGS -->|Earn Dates, Concall Times| INGESTION
    PRICE -->|Historical Closes| DRIFT

    INGESTION --> CACHE
    CACHE --> DRIFT
    DRIFT --> CACHE

    CACHE --> API
    API -->|REST JSON| DASHBOARD

    DASHBOARD --> FILTER
    FILTER --> TABLE
    DASHBOARD --> INDICATORS
```

### Data Flow

1. **Ingestion Cycle**: Scheduled jobs fetch data from Tijori API and Earnings Calendar API
2. **Drift Calculation**: After ingestion, the Drift Calculator computes Delta_Earn and Delta_Call values
3. **API Serving**: REST endpoints serve aggregated data to the frontend
4. **Client Filtering**: Frontend applies filters client-side for responsive UX

## Components and Interfaces

### Backend Components

#### 1. Ingestion Service

```typescript
interface IngestionService {
  // Fetch and store symbols from Tijori API
  refreshSymbols(): Promise<RefreshResult>;
  
  // Fetch and store earnings calendar events
  refreshEarningsCalendar(quarters: Quarter[]): Promise<RefreshResult>;
  
  // Get current feed status
  getFeedStatus(): FeedStatus;
  
  // Get last successful refresh timestamps
  getRefreshTimestamps(): RefreshTimestamps;
}

interface RefreshResult {
  success: boolean;
  recordCount: number;
  timestamp: Date;
  error?: string;
}

interface FeedStatus {
  tijori: 'Fresh' | 'Stale';
  earnings: 'Fresh' | 'Stale';
  tijoriLastSuccess: Date | null;
  earningsLastSuccess: Date | null;
  consecutiveFailures: {
    tijori: number;
    earnings: number;
  };
}
```

#### 2. Drift Calculator

```typescript
interface DriftCalculator {
  // Calculate all drift values for a row
  calculateDrift(row: EarningsEvent, priceHistory: PriceHistory): DriftResult;
  
  // Determine if a symbol is a debut
  isDebut(ticker: string, currentQuarter: Quarter): boolean;
  
  // Get baseline price for a concall
  getBaselinePrice(concallDatetime: Date, priceHistory: PriceHistory): number | null;
}

interface DriftResult {
  deltaEarn: number | null;
  deltaCall1D: number | null;
  deltaCall2D: number | null;
  deltaCall3D: number | null;
  baselinePrice: number | null;
  hasBaseline: boolean;
}
```

#### 3. REST API Endpoints

```typescript
// GET /api/symbols
// Returns all symbols with current MCap and LTP

// GET /api/events?quarter={quarter}
// Returns all events for a quarter with drift calculations

// GET /api/status
// Returns feed status, market status, and refresh timestamps

// GET /api/sectors
// Returns distinct sector list

// GET /api/quarters
// Returns available quarters
```

### Frontend Components

#### 1. Dashboard Component

```typescript
interface DashboardProps {
  // No props - root component
}

interface DashboardState {
  rows: Row[];
  filters: FilterState;
  sortConfig: SortConfig;
  columnVisibility: ColumnVisibility;
  viewMode: 'Comfy' | 'Compact';
  theme: 'Light' | 'Dark';
  feedStatus: FeedStatus;
  marketStatus: 'Open' | 'Closed';
}
```

#### 2. Filter Engine

```typescript
interface FilterState {
  quarter: Quarter;
  dateRange: DateRangeFilter;
  sector: string | null;
  mCapMin: number | null;
  mCapMax: number | null;
  movement: 'ALL' | 'TOP_GAINERS' | 'TOP_LOSERS';
  debut: 'Include' | 'Exclude' | 'Only';
  search: string;
}

interface DateRangeFilter {
  type: 'ALL' | 'Yesterday' | 'Today' | 'Tomorrow' | 'Next7Days' | 'Last7Days' | 'Custom';
  customStart?: Date;
  customEnd?: Date;
}

interface FilterEngine {
  applyFilters(rows: Row[], filters: FilterState): Row[];
  applySort(rows: Row[], sortConfig: SortConfig): Row[];
}
```

## Data Models

### Symbol

```typescript
interface Symbol {
  ticker: string;
  companyName: string;
  exchange: 'NSE' | 'BSE' | 'BOTH';
  sector: string;
  mCap: number;           // Market cap in Rupees
  ltp: number;            // Last traded price in Rupees
  fetchTimestamp: Date;
}
```

### Earnings Event

```typescript
interface EarningsEvent {
  ticker: string;
  quarter: Quarter;       // e.g., "Q1FY27"
  earnDate: Date | null;
  concallDatetime: Date | null;
}
```

### Row (Combined Display Model)

```typescript
interface Row {
  ticker: string;
  companyName: string;
  exchange: 'NSE' | 'BSE' | 'BOTH';
  sector: string;
  mCap: number;
  mCapCr: number;         // Market cap in Crore for display
  ltp: number;
  quarter: Quarter;
  earnDate: Date | null;
  concallDatetime: Date | null;
  deltaEarn: number | null;
  deltaCall1D: number | null;
  deltaCall2D: number | null;
  deltaCall3D: number | null;
  baselinePrice: number | null;
  hasBaseline: boolean;
  isDebut: boolean;
}
```

### Price History

```typescript
interface PriceHistory {
  ticker: string;
  // Map of ISO date string to closing price
  closes: Map<string, number>;
}

interface TradingCalendar {
  // Check if a date is a trading day
  isTradingDay(date: Date): boolean;
  
  // Get next N trading days from a date
  getNextTradingDays(fromDate: Date, count: number): Date[];
  
  // Get the last trading day at or before a date
  getLastTradingDayOnOrBefore(date: Date): Date;
}
```

### Quarter

```typescript
type Quarter = 'Q1FY27' | 'Q2FY27' | 'Q3FY27' | 'Q4FY26' | 'Q3FY26' | 'Q2FY26' | 'Q1FY26';

interface QuarterUtils {
  // Parse quarter string
  parseQuarter(q: string): { fiscalYear: number; quarter: 1 | 2 | 3 | 4 };
  
  // Get preceding quarters
  getPrecedingQuarters(q: Quarter, count: number): Quarter[];
  
  // Get quarter date range
  getQuarterDateRange(q: Quarter): { start: Date; end: Date };
}
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Symbol Storage Completeness

*For any* valid Tijori API response containing symbol data, the Ingestion_Service SHALL store each symbol with all required fields (ticker, companyName, exchange, sector, mCap, ltp, fetchTimestamp) populated.

**Validates: Requirements 1.2**

### Property 2: Earnings Event Storage Completeness

*For any* valid Earnings Calendar API response containing event data, the Ingestion_Service SHALL store each event with all required fields (ticker, quarter, earnDate, concallDatetime) populated.

**Validates: Requirements 2.2**

### Property 3: Delta_Call_1D Calculation Accuracy

*For any* row with a non-null Concall_Datetime, valid baseline price B, and valid close price C1 on trading day 1 after concall, Delta_Call_1D SHALL equal ((C1 - B) / B) * 100.

**Validates: Requirements 3.1**

### Property 4: Delta_Call_2D Calculation Accuracy

*For any* row with a non-null Concall_Datetime, valid baseline price B, and valid close price C2 on trading day 2 after concall, Delta_Call_2D SHALL equal ((C2 - B) / B) * 100.

**Validates: Requirements 3.2**

### Property 5: Delta_Call_3D Calculation Accuracy

*For any* row with a non-null Concall_Datetime, valid baseline price B, and valid close price C3 on trading day 3 after concall, Delta_Call_3D SHALL equal ((C3 - B) / B) * 100.

**Validates: Requirements 3.3**

### Property 6: Baseline Price Derivation

*For any* Concall_Datetime and price history containing closes, Baseline_Price SHALL equal the close on the last trading day at or before Concall_Datetime.

**Validates: Requirements 3.4**

### Property 7: Baseline Count Accuracy

*For any* set of filtered rows, the displayed baselineCount SHALL equal the count of rows where hasBaseline is true.

**Validates: Requirements 3.10**

### Property 8: Delta_Earn Calculation Accuracy

*For any* row with a non-null Earn_Date, valid close price P_before on the last trading day before Earn_Date, and valid close price P_after on the first trading day at or after Earn_Date, Delta_Earn SHALL equal ((P_after - P_before) / P_before) * 100.

**Validates: Requirements 4.1**

### Property 9: Quarter Filter Correctness

*For any* set of rows and selected quarter Q, the Filter_Engine SHALL return only rows whose quarter field equals Q.

**Validates: Requirements 5.2**

### Property 10: Date Range Summary Accuracy

*For any* filtered view containing rows with Concall_Datetime values, the displayed date range summary SHALL show the minimum and maximum Concall_Datetime dates present.

**Validates: Requirements 5.4**

### Property 11: Debut Detection Correctness

*For any* ticker and selected quarter Q, the Drift_Calculator SHALL mark the row as Debut if and only if no earnings event exists for that ticker in the 4 fiscal quarters immediately preceding Q.

**Validates: Requirements 6.1**

### Property 12: Debut Exclude Filter Correctness

*For any* set of rows with Debut filter set to "Exclude", the Filter_Engine SHALL return only rows where isDebut is false.

**Validates: Requirements 6.4**

### Property 13: Debut Only Filter Correctness

*For any* set of rows with Debut filter set to "Only", the Filter_Engine SHALL return only rows where isDebut is true.

**Validates: Requirements 6.5**

### Property 14: Today Date Filter Correctness

*For any* set of rows and current date D in Asia/Kolkata, the Filter_Engine with "Today" filter SHALL return only rows whose Concall_Datetime date equals D.

**Validates: Requirements 7.2**

### Property 15: Tomorrow Date Filter Correctness

*For any* set of rows and current date D in Asia/Kolkata, the Filter_Engine with "Tomorrow" filter SHALL return only rows whose Concall_Datetime date equals D + 1 day.

**Validates: Requirements 7.3**

### Property 16: Yesterday Date Filter Correctness

*For any* set of rows and current date D in Asia/Kolkata, the Filter_Engine with "Yesterday" filter SHALL return only rows whose Concall_Datetime date equals D - 1 day.

**Validates: Requirements 7.4**

### Property 17: Next 7 Days Date Filter Correctness

*For any* set of rows and current date D in Asia/Kolkata, the Filter_Engine with "Next 7 days" filter SHALL return only rows whose Concall_Datetime date is between D and D + 7 days inclusive.

**Validates: Requirements 7.5**

### Property 18: Last 7 Days Date Filter Correctness

*For any* set of rows and current date D in Asia/Kolkata, the Filter_Engine with "Last 7 days" filter SHALL return only rows whose Concall_Datetime date is between D - 7 days and D inclusive.

**Validates: Requirements 7.6**

### Property 19: Custom Date Range Filter Correctness

*For any* set of rows and custom date range [start, end], the Filter_Engine SHALL return only rows whose Concall_Datetime date is between start and end inclusive.

**Validates: Requirements 7.7**

### Property 20: ALL Date Filter Returns All Rows

*For any* set of rows, the Filter_Engine with "ALL" date filter SHALL return all rows without date restriction.

**Validates: Requirements 7.9**

### Property 21: Top Gainers Filter and Sort Correctness

*For any* set of rows, the Filter_Engine with "TOP GAINERS" filter SHALL return only rows where Delta_Call_1D > 0, sorted by Delta_Call_1D in descending order.

**Validates: Requirements 8.2**

### Property 22: Top Losers Filter and Sort Correctness

*For any* set of rows, the Filter_Engine with "TOP LOSERS" filter SHALL return only rows where Delta_Call_1D < 0, sorted by Delta_Call_1D in ascending order.

**Validates: Requirements 8.3**

### Property 23: Sector Filter Correctness

*For any* set of rows and selected sector S (not "All sectors"), the Filter_Engine SHALL return only rows whose sector equals S.

**Validates: Requirements 9.2**

### Property 24: All Sectors Filter Returns All Rows

*For any* set of rows, the Filter_Engine with "All sectors" SHALL return all rows without sector restriction.

**Validates: Requirements 9.3**

### Property 25: MCap Minimum Filter Correctness

*For any* set of rows and minimum MCap bound M, the Filter_Engine SHALL return only rows whose mCapCr >= M.

**Validates: Requirements 10.2**

### Property 26: MCap Maximum Filter Correctness

*For any* set of rows and maximum MCap bound X, the Filter_Engine SHALL return only rows whose mCapCr <= X.

**Validates: Requirements 10.3**

### Property 27: Search Filter Correctness

*For any* set of rows and search query Q (length >= 1), the Filter_Engine SHALL return only rows whose ticker or companyName contains Q as a case-insensitive substring.

**Validates: Requirements 11.2**

### Property 28: Ascending Sort Correctness

*For any* set of rows and column C, sorting ascending SHALL produce rows where each row's C value is <= the next row's C value (nulls at end).

**Validates: Requirements 12.1, 12.4**

### Property 29: Descending Sort Correctness

*For any* set of rows and column C, sorting descending SHALL produce rows where each row's C value is >= the next row's C value (nulls at end).

**Validates: Requirements 12.2, 12.4**

### Property 30: CSV Export Row Completeness

*For any* filtered and sorted view, the exported CSV SHALL contain exactly the visible rows with all required columns.

**Validates: Requirements 16.2, 16.3**

### Property 31: CSV Filename Format Correctness

*For any* quarter Q and timestamp T, the CSV filename SHALL match the pattern `pcd-{Q}-{yyyyMMddHHmm}.csv` where yyyyMMddHHmm is T in Asia/Kolkata timezone.

**Validates: Requirements 16.4**

### Property 32: TradingView URL Construction Correctness

*For any* row with ticker T and exchange E, the TradingView URL SHALL equal `https://www.tradingview.com/symbols/{E}-{T}/`.

**Validates: Requirements 17.2**

### Property 33: TradingView URL Uses NSE for Dual-Listed

*For any* row with exchange "BOTH", the TradingView URL SHALL use "NSE" as the exchange component.

**Validates: Requirements 17.3**

### Property 34: Feed Status Fresh Threshold

*For any* refresh timestamp T within 2 times the configured refresh interval from now, Feed_Status SHALL be "Fresh".

**Validates: Requirements 18.2**

### Property 35: Feed Status Stale Threshold

*For any* refresh timestamp T more than 2 times the configured refresh interval from now, Feed_Status SHALL be "Stale".

**Validates: Requirements 18.3**

### Property 36: Market Status Open During Trading Hours

*For any* time T in Asia/Kolkata between 09:15 and 15:30 on a trading day, Market_Status SHALL be "Open".

**Validates: Requirements 19.2**

### Property 37: Market Status Closed Outside Trading Hours

*For any* time T in Asia/Kolkata outside 09:15-15:30 or on a non-trading day, Market_Status SHALL be "Closed".

**Validates: Requirements 19.3**

### Property 38: Visible Count Accuracy

*For any* filtered view, visibleCount SHALL equal the number of rows currently displayed.

**Validates: Requirements 20.2**

### Property 39: Total Count Accuracy

*For any* selected quarter Q, totalCount SHALL equal the number of rows for Q before any filters are applied.

**Validates: Requirements 20.3**

### Property 40: Baseline Count in Summary Accuracy

*For any* filtered view, baselineCount SHALL equal the count of displayed rows where hasBaseline is true.

**Validates: Requirements 20.4**



## Error Handling

### Backend Error Handling

#### API Integration Errors

1. **Tijori API Errors**
   - On HTTP error (4xx, 5xx) or timeout: Retain previous snapshot, increment consecutive failure counter
   - After 3 consecutive failures: Set `tijoriFeedUnavailable` flag to true
   - On successful recovery: Reset failure counter, clear unavailable flag

2. **Earnings Calendar API Errors**
   - On HTTP error or malformed JSON: Retain previous snapshot, increment consecutive failure counter
   - After 3 consecutive failures: Set `earningsFeedUnavailable` flag to true
   - On successful recovery: Reset failure counter, clear unavailable flag

3. **Price History Service Errors**
   - On missing price data: Set drift values to null, mark row as "no baseline"
   - Log missing price gaps for monitoring

#### Data Validation Errors

1. **Missing Required Fields**
   - Symbol without ticker: Skip record, log warning
   - Event without quarter: Skip record, log warning
   - Missing sector: Default to "Unclassified"

2. **Invalid Data Formats**
   - Invalid date strings: Parse with fallback to null
   - Invalid numeric values: Parse with fallback to null
   - Malformed quarter strings: Reject and log

### Frontend Error Handling

#### API Response Errors

1. **Network Errors**
   - Display offline indicator
   - Retry with exponential backoff (max 3 retries)
   - Show cached data if available

2. **API Error Responses**
   - Display error banner with context
   - Continue showing last successful data

#### User Input Validation

1. **Custom Date Range**
   - Start > End: Swap values automatically
   - Invalid date format: Show validation message, retain previous filter

2. **MCap Range**
   - Min > Max: Swap values automatically (as per requirement 10.4)
   - Negative values: Clamp to 0

3. **Search Input**
   - Sanitize input to prevent XSS
   - Debounce input (300ms) to prevent excessive filtering

### Error State Display

| Error State | User Message | Behavior |
|-------------|--------------|----------|
| Tijori API down (3+ failures) | "Tijori feed unavailable — showing last successful snapshot from {timestamp}" | Show banner, continue with cached data |
| Earnings API down (3+ failures) | "Earnings calendar unavailable — showing last successful snapshot from {timestamp}" | Show banner, continue with cached data |
| No events for quarter | "No events for {Quarter}" | Show in place of table body |
| No rows to export | "No rows to export" | Toast notification, no file generated |
| Custom date range invalid | "Start date must be on or before end date" | Validation message, retain previous filter |


## Testing Strategy

### Overview

This feature uses a dual testing approach:
- **Unit tests**: Verify specific examples, edge cases, and error conditions
- **Property-based tests**: Verify universal properties across all inputs using random generation

Property-based tests will use **fast-check** for TypeScript, configured to run minimum 100 iterations per property.

### Unit Test Coverage

#### Backend Unit Tests

1. **Ingestion Service**
   - Parse valid Tijori API response
   - Handle missing sector field (defaults to "Unclassified")
   - Handle API error response (retain previous snapshot)
   - Parse valid Earnings Calendar response
   - Handle missing Concall time (default to 00:00)
   - Handle missing Concall event (store with null Concall_Datetime)

2. **Drift Calculator**
   - Calculate Delta_Call_1D with known values
   - Calculate Delta_Call_2D with known values
   - Calculate Delta_Call_3D with known values
   - Calculate Delta_Earn with known values
   - Handle missing baseline price (return nulls)
   - Handle missing future closes (return null for unavailable windows)
   - Identify debut symbols correctly
   - Identify non-debut symbols correctly

3. **Trading Calendar**
   - Identify trading days
   - Identify non-trading days (weekends, holidays)
   - Get next N trading days
   - Get last trading day on or before date

#### Frontend Unit Tests

1. **Filter Engine**
   - Filter by quarter
   - Filter by Today/Tomorrow/Yesterday
   - Filter by Next 7 days / Last 7 days
   - Filter by custom date range
   - Filter by sector
   - Filter by MCap range
   - Filter by movement (gainers/losers)
   - Filter by debut status
   - Search by ticker
   - Search by company name
   - Combine multiple filters

2. **Sort Logic**
   - Sort ascending by column
   - Sort descending by column
   - Handle null values (place at end)
   - Toggle sort direction on repeated clicks

3. **UI Components**
   - Display DEBUT tag for debut rows
   - Display em-dash for null values
   - Display row count summary
   - Display date range summary
   - Construct TradingView URLs correctly

### Property-Based Test Coverage

Each property test references a Correctness Property from the design document.

```typescript
// Example property test structure
describe('Drift Calculator Properties', () => {
  // Feature: post-concall-drift-dashboard, Property 3: Delta_Call_1D Calculation Accuracy
  it('should calculate Delta_Call_1D correctly for any valid inputs', () => {
    fc.assert(
      fc.property(
        fc.float({ min: 0.01, max: 10000 }), // baseline
        fc.float({ min: 0.01, max: 10000 }), // close T+1
        (baseline, closeT1) => {
          const expected = ((closeT1 - baseline) / baseline) * 100;
          const result = calculateDeltaCall1D(baseline, closeT1);
          return Math.abs(result - expected) < 0.0001;
        }
      ),
      { numRuns: 100 }
    );
  });
});
```

#### Property Tests to Implement

| Property # | Test Description | Generator Strategy |
|------------|-----------------|-------------------|
| 3, 4, 5 | Delta_Call calculation | Generate random baseline and close prices |
| 6 | Baseline price derivation | Generate random concall dates and price histories |
| 8 | Delta_Earn calculation | Generate random pre/post earn closes |
| 9 | Quarter filter | Generate random rows with various quarters |
| 11 | Debut detection | Generate random ticker histories |
| 12, 13 | Debut filter | Generate rows with mixed debut status |
| 14-20 | Date range filters | Generate rows with various concall dates |
| 21, 22 | Gainers/Losers filter | Generate rows with varied Delta_Call_1D values |
| 23, 24 | Sector filter | Generate rows with various sectors |
| 25, 26 | MCap filter | Generate rows with various MCap values |
| 27 | Search filter | Generate rows and random search queries |
| 28, 29 | Sort correctness | Generate unsorted rows, verify sort order |
| 32, 33 | TradingView URL | Generate tickers and exchanges |
| 34, 35 | Feed status | Generate timestamps relative to refresh interval |
| 36, 37 | Market status | Generate timestamps at various times/days |

### Integration Tests

1. **API Integration**
   - End-to-end data fetch from mock Tijori API
   - End-to-end data fetch from mock Earnings Calendar API
   - Error recovery after API failures

2. **Full Dashboard Flow**
   - Load data and display table
   - Apply filters and verify results
   - Export CSV and verify contents
   - Click ticker and verify TradingView URL

### Test Environment

- **Unit/Property Tests**: Jest + fast-check
- **Integration Tests**: Playwright or Cypress for E2E
- **Mock APIs**: MSW (Mock Service Worker) for API mocking
- **Coverage Target**: 80% line coverage for business logic

