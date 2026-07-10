# Requirements Document

## Introduction

The Post-Concall Announcement Drift Dashboard is a web-based stock market analytics tool that tracks how NSE- and BSE-listed stocks move after their quarterly earnings conference calls (concalls). The dashboard integrates multiple data sources to provide comprehensive stock tracking:

- **Tijori API** for concall schedules and earnings calendar data
- **Finedge API** for financial data and fundamentals
- **Screener.in** for upcoming concalls reference
- **Internal Prices API** for real-time Last Traded Price (LTP)
- **Sector Rotation API** for stock symbol lookups across NSE, BSE, and company names

The dashboard computes discrete price drift windows (1-day, 2-day, and 3-day) after each concall rather than cumulative "till date" values, enabling consistent short-term reaction analysis. Users can filter by quarter (with Q1FY27 as the default for the current fiscal year), date ranges, sectors, market cap, top gainers/losers, and debut stocks (newly listed IPOs reporting earnings for the first time).

## Glossary

- **Dashboard**: The Post-Concall Announcement Drift single-page web application.
- **Ingestion_Service**: The backend component that fetches, normalizes, caches, and serves data from all integrated APIs.
- **Tijori_API**: The API at `https://www.tijoristack.ai/api/v1/docs/concalls/` used to retrieve concall schedules and earnings calendar data.
- **Finedge_API**: The API at `https://www.finedgeapi.com/financial-data-api-documentation` used to retrieve financial data.
- **Screener_API**: The reference source at `https://www.screener.in/concalls/upcoming/` for upcoming concalls data.
- **Internal_Prices_API**: The internal API at `http://<internal-prices-host>` with endpoint `GET /prices/all` for LTP data.
- **Sector_Rotation_API**: The API at `http://<sector-rotation-host>/api/v1/stocks/lookup` for symbol lookups by NSE ticker, BSE code, or company name.
- **Drift_Calculator**: The component that computes percentage price change over 1-day, 2-day, and 3-day windows following a concall.
- **Filter_Engine**: The Dashboard component that applies quarter, date range, sector, market cap, gainer/loser, debut, and search filters.
- **Row**: A single ticker-plus-quarter record shown in the Dashboard table.
- **LTP**: Last Traded Price of a symbol during the most recent completed or ongoing trading session.
- **MCap**: Market Capitalization in Indian Rupees, typically expressed in Crore (Cr) units in the UI.
- **Quarter**: An Indian fiscal quarter identifier in the format Q{1-4}FY{YY}, for example Q1FY27 covers April to June 2026.
- **Concall_Datetime**: The scheduled date and time of the quarterly earnings conference call.
- **Delta_Event**: The percentage change in closing price from the trading day before the earnings announcement to the trading day after.
- **Delta_Call_1D**: The percentage change in closing price from the last close before Concall_Datetime to the close 1 trading day after.
- **Delta_Call_2D**: The percentage change in closing price from the last close before Concall_Datetime to the close 2 trading days after.
- **Delta_Call_3D**: The percentage change in closing price from the last close before Concall_Datetime to the close 3 trading days after.
- **Baseline_Price**: The closing price on the last trading day at or before Concall_Datetime.
- **Debut**: A symbol reporting quarterly earnings for the first time (newly listed after IPO with no prior 4 quarters of results).
- **Feed_Status**: A Dashboard indicator with values Fresh or Stale reflecting data recency.
- **Market_Status**: A Dashboard indicator with values Open or Closed reflecting NSE/BSE session status.
- **View_Mode**: The row density setting with values Comfy or Compact.

## Requirements

### Requirement 1: Concall Calendar Ingestion from Tijori API

**User Story:** As a trader, I want the Dashboard to load earnings concall schedules from Tijori, so that I can see when each company has their earnings calls.

#### Acceptance Criteria

1. WHEN the Ingestion_Service starts a scheduled refresh cycle, THE Ingestion_Service SHALL request concall schedules from the Tijori_API at `https://www.tijoristack.ai/api/v1/docs/concalls/`.
2. WHEN the Tijori_API returns a successful response, THE Ingestion_Service SHALL extract and store each concall event with ticker, company name, Concall_Datetime, and quarter.
3. THE Ingestion_Service SHALL refresh Tijori concall data at a configurable interval with a default of 15 minutes.
4. IF the Tijori_API returns an HTTP error or malformed payload, THEN THE Ingestion_Service SHALL retain the previous successful snapshot and mark Feed_Status as Stale.
5. WHEN the Ingestion_Service stores a concall event, THE Ingestion_Service SHALL record the fetch timestamp on the record.

### Requirement 2: LTP Ingestion from Internal Prices API

**User Story:** As a trader, I want the Dashboard to display the latest traded price for each stock, so that I can see current market values.

#### Acceptance Criteria

1. WHEN the Ingestion_Service starts a price refresh cycle, THE Ingestion_Service SHALL request all prices from the Internal_Prices_API at `http://<internal-prices-host>/prices/all`.
2. WHEN the Internal_Prices_API returns a successful response, THE Ingestion_Service SHALL store the LTP for each symbol keyed by ticker.
3. THE Ingestion_Service SHALL refresh LTP data at a configurable interval with a default of 1 minute during market hours and 15 minutes outside market hours.
4. IF the Internal_Prices_API returns an HTTP error or timeout, THEN THE Ingestion_Service SHALL retain the previous LTP values and mark Feed_Status as Stale.
5. WHEN the Dashboard renders a Row, THE Dashboard SHALL display LTP formatted with 2 decimal places and INR prefix.

### Requirement 3: Symbol Lookup via Sector Rotation API

**User Story:** As a trader, I want the Dashboard to resolve stock symbols across NSE, BSE, and company names, so that all data sources can be unified.

#### Acceptance Criteria

1. WHEN the Ingestion_Service needs to resolve an NSE ticker, THE Ingestion_Service SHALL query the Sector_Rotation_API at `http://<sector-rotation-host>/api/v1/stocks/lookup?nse={TICKER}`.
2. WHEN the Ingestion_Service needs to resolve a BSE code, THE Ingestion_Service SHALL query the Sector_Rotation_API at `http://<sector-rotation-host>/api/v1/stocks/lookup?bse={CODE}`.
3. WHEN the Ingestion_Service needs to resolve a company name, THE Ingestion_Service SHALL query the Sector_Rotation_API at `http://<sector-rotation-host>/api/v1/stocks/lookup?name={URL_ENCODED_NAME}`.
4. WHEN the Sector_Rotation_API returns a match, THE Ingestion_Service SHALL cache the mapping of NSE ticker, BSE code, and company name for 24 hours.
5. IF the Sector_Rotation_API returns no match for a query, THEN THE Ingestion_Service SHALL log the unresolved symbol and exclude the Row from display until manually mapped.
6. THE Ingestion_Service SHALL use the resolved mappings to unify records from Tijori_API, Finedge_API, and Internal_Prices_API.

### Requirement 4: Financial Data from Finedge API

**User Story:** As a trader, I want the Dashboard to display market cap and sector classification from Finedge, so that I can filter and analyze by company fundamentals.

#### Acceptance Criteria

1. WHEN the Ingestion_Service starts a financial data refresh cycle, THE Ingestion_Service SHALL request company fundamentals from the Finedge_API at `https://www.finedgeapi.com/`.
2. WHEN the Finedge_API returns company data, THE Ingestion_Service SHALL extract and store MCap and sector for each ticker.
3. THE Ingestion_Service SHALL refresh Finedge financial data at a configurable interval with a default of 60 minutes.
4. IF the Finedge_API returns an HTTP error or malformed payload, THEN THE Ingestion_Service SHALL retain the previous values and mark Feed_Status as Stale.
5. WHERE the Finedge_API returns a null or empty sector, THE Ingestion_Service SHALL store sector as "Unclassified".

### Requirement 5: Upcoming Concalls Reference from Screener.in

**User Story:** As a trader, I want the Dashboard to cross-reference upcoming concalls from Screener.in, so that I have comprehensive coverage of scheduled events.

#### Acceptance Criteria

1. WHEN the Ingestion_Service starts a scheduled refresh cycle, THE Ingestion_Service SHALL fetch upcoming concall data from Screener_API at `https://www.screener.in/concalls/upcoming/`.
2. WHEN the Screener_API returns concall listings, THE Ingestion_Service SHALL merge events with Tijori_API data using the resolved symbol mappings.
3. IF a concall exists in Screener_API but not in Tijori_API, THEN THE Ingestion_Service SHALL add the event to the calendar with source marked as "Screener".
4. IF a concall exists in both sources with different Concall_Datetime values, THEN THE Ingestion_Service SHALL prefer the Tijori_API value and log the discrepancy.
5. THE Ingestion_Service SHALL refresh Screener concall data at a configurable interval with a default of 30 minutes.

### Requirement 6: Post-Concall Drift Calculation (1D, 2D, 3D Windows)

**User Story:** As a trader, I want to see 1-day, 2-day, and 3-day price drift after concalls as separate discrete values, so that I can analyze short-term reactions consistently.

#### Acceptance Criteria

1. WHEN the Drift_Calculator processes a Row with a non-null Concall_Datetime, THE Drift_Calculator SHALL compute Delta_Call_1D as ((close on trading day 1 after Concall_Datetime) minus Baseline_Price) divided by Baseline_Price multiplied by 100.
2. WHEN the Drift_Calculator processes a Row with a non-null Concall_Datetime, THE Drift_Calculator SHALL compute Delta_Call_2D as ((close on trading day 2 after Concall_Datetime) minus Baseline_Price) divided by Baseline_Price multiplied by 100.
3. WHEN the Drift_Calculator processes a Row with a non-null Concall_Datetime, THE Drift_Calculator SHALL compute Delta_Call_3D as ((close on trading day 3 after Concall_Datetime) minus Baseline_Price) divided by Baseline_Price multiplied by 100.
4. THE Drift_Calculator SHALL define Baseline_Price as the closing price on the last trading day at or before Concall_Datetime.
5. IF the required trading day close after Concall_Datetime has not yet occurred, THEN THE Drift_Calculator SHALL set the corresponding window value to null.
6. IF Baseline_Price is unavailable for a Row, THEN THE Drift_Calculator SHALL set Delta_Call_1D, Delta_Call_2D, and Delta_Call_3D to null and mark the Row as "no baseline".
7. THE Drift_Calculator SHALL NOT compute Delta_Call values as cumulative percentage change from Concall_Datetime to the current date.

### Requirement 7: Historical Price Retrieval for Drift Calculation

**User Story:** As a trader, I want the Dashboard to fetch historical prices to calculate drift windows, so that 1D, 2D, and 3D values are accurate.

#### Acceptance Criteria

1. WHEN the Drift_Calculator needs to compute drift for a Row, THE Ingestion_Service SHALL retrieve historical daily closing prices from the Internal_Prices_API or Finedge_API.
2. THE Ingestion_Service SHALL retrieve closing prices for the range from 5 trading days before Concall_Datetime to 5 trading days after Concall_Datetime.
3. WHEN the Ingestion_Service retrieves historical prices, THE Ingestion_Service SHALL cache them keyed by ticker and date for 24 hours.
4. IF historical price data is unavailable for a required date, THEN THE Drift_Calculator SHALL set the corresponding Delta_Call value to null.
5. THE Dashboard SHALL display Delta_Call_1D, Delta_Call_2D, and Delta_Call_3D as three distinct values in the Δ call column with clear 1D, 2D, 3D labels.
6. WHEN a Delta_Call window value is null, THE Dashboard SHALL display an em-dash "—" in that window's slot.

### Requirement 8: Delta Event Calculation

**User Story:** As a trader, I want to see the price reaction on the earnings event date, so that I can compare it to post-concall drift.

#### Acceptance Criteria

1. WHEN the Drift_Calculator processes a Row with an earnings announcement date, THE Drift_Calculator SHALL compute Delta_Event as ((close on the first trading day at or after announcement) minus (close on the last trading day before announcement)) divided by (close on the last trading day before announcement) multiplied by 100.
2. IF the close on the first trading day at or after the announcement is not yet available, THEN THE Drift_Calculator SHALL set Delta_Event to null.
3. WHEN Delta_Event is null, THE Dashboard SHALL display an em-dash "—" in the Δ event column.
4. THE Dashboard SHALL display Delta_Event formatted as a percentage with 2 decimal places and a + or - sign.

### Requirement 9: Debut Stock Detection and Filtering

**User Story:** As a trader, I want the Dashboard to identify newly listed debut stocks and let me filter them, so that I can distinguish first-time reporters from established companies.

#### Acceptance Criteria

1. WHEN the Drift_Calculator processes a Row for the selected Quarter, THE Drift_Calculator SHALL mark the Row as Debut if no earnings event exists for the same ticker in any of the 4 fiscal quarters immediately preceding the selected Quarter.
2. WHEN the Dashboard renders a Row marked as Debut, THE Dashboard SHALL display a "DEBUT" badge adjacent to the ticker in a distinct color.
3. THE Dashboard SHALL present a Debut filter with the values Include, Exclude, and Only, with Include as the default.
4. WHEN the user selects the Exclude value on the Debut filter, THE Filter_Engine SHALL remove all Rows marked as Debut from the current view.
5. WHEN the user selects the Only value on the Debut filter, THE Filter_Engine SHALL retain only Rows marked as Debut in the current view.
6. WHERE a Row is marked as Debut and the Debut filter value is Include, THE Dashboard SHALL retain the Row in the current view with the DEBUT badge visible.
7. THE Dashboard SHALL display the count of Debut stocks in the current filtered view next to the Debut filter.

### Requirement 10: Quarter Selection with Q1FY27 Default

**User Story:** As a trader, I want to switch between fiscal quarters with Q1FY27 as the default, so that I can analyze drift for the current and past reporting cycles.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Quarter selector containing Q1FY27 as the default selection.
2. THE Dashboard SHALL include Q4FY26, Q3FY26, Q2FY26, and Q1FY26 as additional options in the Quarter selector.
3. WHEN the user selects a Quarter, THE Filter_Engine SHALL restrict the Row set to events whose quarter matches the selected Quarter.
4. WHEN the user selects Q1FY27, THE Dashboard SHALL display the heading "Q1FY27 Concall Drift" above the table.
5. WHEN the user selects a Quarter for which no events are loaded, THE Dashboard SHALL display the message "No events for {Quarter}" in place of the table body.
6. THE Dashboard SHALL persist the last selected Quarter in browser local storage under the key `pcd.quarter` and restore that selection on the next visit.
7. WHEN the user selects a Quarter, THE Dashboard SHALL update the event date range summary to show the first and last Concall_Datetime in the filtered view.

### Requirement 11: Date Range Filters

**User Story:** As a trader, I want to filter concalls by relative date ranges, so that I can focus on events near the current date.

#### Acceptance Criteria

1. THE Dashboard SHALL present date range filter options labeled ALL, Yesterday, Today, Tomorrow, Next 7 days, Last 7 days, and Custom.
2. WHEN the user selects Today, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date equals the current date in Asia/Kolkata.
3. WHEN the user selects Tomorrow, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date equals the current date plus 1 day in Asia/Kolkata.
4. WHEN the user selects Yesterday, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date equals the current date minus 1 day in Asia/Kolkata.
5. WHEN the user selects Next 7 days, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date is between the current date and the current date plus 7 days inclusive.
6. WHEN the user selects Last 7 days, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date is between the current date minus 7 days and the current date inclusive.
7. WHEN the user selects Custom and provides a start date and end date, THE Filter_Engine SHALL retain Rows whose Concall_Datetime is between the start and end dates inclusive.
8. IF the user selects Custom with start date later than end date, THEN THE Dashboard SHALL display "Start date must be on or before end date" and retain the previous filter.
9. WHEN the user selects ALL, THE Filter_Engine SHALL apply no date range restriction.

### Requirement 12: Movement Filter (Gainers and Losers)

**User Story:** As a trader, I want to filter for top gainers or top losers after concalls, so that I can spot the strongest reactions.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Movement filter with the values ALL, TOP GAINERS, and TOP LOSERS, with ALL as the default.
2. WHEN the user selects TOP GAINERS, THE Filter_Engine SHALL retain Rows whose Delta_Call_1D is greater than 0 and sort by Delta_Call_1D in descending order.
3. WHEN the user selects TOP LOSERS, THE Filter_Engine SHALL retain Rows whose Delta_Call_1D is less than 0 and sort by Delta_Call_1D in ascending order.
4. IF a Row has Delta_Call_1D equal to null, THEN THE Filter_Engine SHALL exclude the Row from TOP GAINERS and TOP LOSERS views.
5. THE Dashboard SHALL display the count of gainers and losers next to each filter option.

### Requirement 13: Sector Filter

**User Story:** As a trader, I want to filter stocks by sector, so that I can focus on industries relevant to my thesis.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Sector filter populated with distinct sector values from the loaded symbol universe plus "All sectors".
2. WHEN the user selects a sector value other than "All sectors", THE Filter_Engine SHALL retain only Rows whose sector matches the selected value.
3. WHEN the user selects "All sectors", THE Filter_Engine SHALL apply no sector restriction.
4. THE Dashboard SHALL display the count of stocks per sector in the filter dropdown.

### Requirement 14: Market Cap Range Filter

**User Story:** As a trader, I want to filter stocks by market cap range, so that I can screen by company size.

#### Acceptance Criteria

1. THE Dashboard SHALL present a market cap range control with minimum and maximum bounds expressed in Crore.
2. WHEN the user adjusts the minimum bound to value M, THE Filter_Engine SHALL retain only Rows whose MCap is greater than or equal to M Crore.
3. WHEN the user adjusts the maximum bound to value X, THE Filter_Engine SHALL retain only Rows whose MCap is less than or equal to X Crore.
4. IF the user sets minimum bound greater than maximum bound, THEN THE Dashboard SHALL swap the bounds before applying the filter.
5. THE Dashboard SHALL provide preset buttons for "Large Cap (>20000 Cr)", "Mid Cap (5000-20000 Cr)", and "Small Cap (<5000 Cr)".

### Requirement 15: Ticker and Company Search

**User Story:** As a trader, I want to search by ticker or company name, so that I can find specific stocks quickly.

#### Acceptance Criteria

1. THE Dashboard SHALL present a search input that accepts free-text queries.
2. WHEN the user types a query of at least 1 character, THE Filter_Engine SHALL retain only Rows whose ticker or company name contains the query as a case-insensitive substring.
3. WHEN the user clears the search input, THE Filter_Engine SHALL apply no search restriction.
4. WHEN the user presses Enter with exactly one matching Row, THE Dashboard SHALL scroll that Row into view and highlight it.
5. THE Dashboard SHALL display search suggestions as the user types based on available tickers and company names.

### Requirement 16: Dashboard Table Display

**User Story:** As a trader, I want to see concall data in a well-organized table, so that I can scan and compare stocks efficiently.

#### Acceptance Criteria

1. THE Dashboard SHALL display columns for Ticker, Company Name, Sector, MCap, LTP, Days Since Concall, Δ event, Concall Date, and Δ call (1D, 2D, 3D).
2. WHEN the Dashboard renders a Row, THE Dashboard SHALL display MCap formatted in Crore with appropriate abbreviations (Cr, K Cr, L Cr).
3. WHEN the Dashboard renders a Row, THE Dashboard SHALL calculate and display Days Since Concall as the difference between current date and Concall_Datetime.
4. WHEN Delta values are positive, THE Dashboard SHALL display them in green with a + prefix.
5. WHEN Delta values are negative, THE Dashboard SHALL display them in red with a - prefix.
6. THE Dashboard SHALL highlight the Δ call column values based on magnitude (darker shades for larger movements).

### Requirement 17: Column Sorting

**User Story:** As a trader, I want to sort the table by any column, so that I can rank stocks by different attributes.

#### Acceptance Criteria

1. WHEN the user clicks a column header, THE Dashboard SHALL sort Rows by that column in ascending order.
2. WHEN the user clicks the same column header again, THE Dashboard SHALL sort Rows by that column in descending order.
3. WHEN the user clicks the same column header a third time, THE Dashboard SHALL clear the sort and restore default sort by Concall_Datetime ascending.
4. WHEN a Row has a null value in the sort column, THE Dashboard SHALL place it at the end regardless of sort direction.
5. THE Dashboard SHALL display a sort direction indicator adjacent to the active sort column.

### Requirement 18: View Mode Toggle (Comfy/Compact)

**User Story:** As a trader, I want to switch between comfortable and compact row heights, so that I can see more rows when needed.

#### Acceptance Criteria

1. THE Dashboard SHALL present a View_Mode toggle with values COMFY and COMPACT, with COMFY as the default.
2. WHEN the user selects COMPACT, THE Dashboard SHALL render each Row with a row height of 28 pixels or less.
3. WHEN the user selects COMFY, THE Dashboard SHALL render each Row with a row height of 40 pixels or more.
4. THE Dashboard SHALL persist the selected View_Mode in browser local storage under key `pcd.view`.

### Requirement 19: Column Visibility Selector

**User Story:** As a trader, I want to choose which columns are visible, so that I can tailor the view to my workflow.

#### Acceptance Criteria

1. THE Dashboard SHALL present a column visibility selector listing all available columns.
2. WHEN the user unchecks a column, THE Dashboard SHALL hide that column from the table.
3. WHEN the user checks a column, THE Dashboard SHALL show that column in the table.
4. THE Dashboard SHALL keep the Ticker column visible at all times and disable its toggle.
5. THE Dashboard SHALL persist column visibility in browser local storage under key `pcd.columns`.

### Requirement 20: Dark Mode

**User Story:** As a trader, I want to toggle a dark theme, so that the Dashboard is easier on my eyes during long sessions.

#### Acceptance Criteria

1. THE Dashboard SHALL present a theme toggle with values Light and Dark.
2. WHEN the user selects Dark, THE Dashboard SHALL apply a dark color theme to all elements.
3. WHEN the user selects Light, THE Dashboard SHALL apply a light color theme to all elements.
4. THE Dashboard SHALL persist the theme in browser local storage under key `pcd.theme`.
5. WHERE the user has not set a theme, THE Dashboard SHALL initialize to match the OS preference via `prefers-color-scheme`.

### Requirement 21: CSV Export

**User Story:** As a trader, I want to export the current view to CSV, so that I can analyze it in a spreadsheet.

#### Acceptance Criteria

1. THE Dashboard SHALL present a CSV export button.
2. WHEN the user clicks the CSV export button, THE Dashboard SHALL generate a CSV containing all visible Rows with all columns.
3. THE Dashboard SHALL include columns: Ticker, Company, Sector, MCap_Cr, LTP, Concall_Date, Delta_Event_Pct, Delta_Call_1D_Pct, Delta_Call_2D_Pct, Delta_Call_3D_Pct, Debut_Flag.
4. THE Dashboard SHALL name the file `pcd-{quarter}-{yyyyMMddHHmm}.csv`.
5. IF the current view contains 0 Rows, THEN THE Dashboard SHALL display "No rows to export" and not generate a file.

### Requirement 22: TradingView Deep Link

**User Story:** As a trader, I want to click a ticker and open TradingView, so that I can inspect the price chart directly.

#### Acceptance Criteria

1. WHEN the user clicks a Ticker cell, THE Dashboard SHALL open TradingView in a new browser tab.
2. THE Dashboard SHALL construct the URL as `https://www.tradingview.com/symbols/{EXCHANGE}-{TICKER}/`.
3. WHERE a Row has both NSE and BSE listings, THE Dashboard SHALL use NSE as the exchange.

### Requirement 23: Feed Freshness Indicator

**User Story:** As a trader, I want to know if the data is fresh or stale, so that I can trust what I see.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Feed_Status indicator with values Fresh and Stale.
2. WHEN the most recent successful refresh completed within 2 times the configured interval, THE Dashboard SHALL set Feed_Status to Fresh.
3. WHEN the most recent successful refresh completed more than 2 times the configured interval ago, THE Dashboard SHALL set Feed_Status to Stale.
4. WHEN Feed_Status is Stale, THE Dashboard SHALL display the age of the last refresh in minutes.

### Requirement 24: Market Session Status Indicator

**User Story:** As a trader, I want to see if the market is open or closed, so that I know if LTP values are updating.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Market_Status indicator with values OPEN and CLOSED.
2. WHEN the current time in Asia/Kolkata is between 09:15 and 15:30 on a trading day, THE Dashboard SHALL set Market_Status to OPEN.
3. WHEN the current time is outside market hours or on a non-trading day, THE Dashboard SHALL set Market_Status to CLOSED.
4. THE Dashboard SHALL recompute Market_Status at least once every 60 seconds.
5. WHEN Market_Status is CLOSED, THE Dashboard SHALL display "STALE" label adjacent to LTP values to indicate they are not live.

### Requirement 25: Row Count and Coverage Summary

**User Story:** As a trader, I want to see how many rows are displayed and data coverage, so that I understand the scope.

#### Acceptance Criteria

1. THE Dashboard SHALL display a summary in the format "{visibleCount} of {totalCount} stocks, {baselineCount} with baseline".
2. WHEN any filter changes, THE Dashboard SHALL update visibleCount to the count of currently displayed Rows.
3. THE Dashboard SHALL define totalCount as the count of Rows in the selected Quarter before filters.
4. THE Dashboard SHALL define baselineCount as the count of displayed Rows with non-null Baseline_Price.

### Requirement 26: API Error Surfacing

**User Story:** As a trader, I want to be informed when data sources fail, so that I don't misread stale data as current.

#### Acceptance Criteria

1. WHEN the Ingestion_Service fails 3 consecutive refreshes against Tijori_API, THE Dashboard SHALL display a banner "Tijori feed unavailable — showing snapshot from {timestamp}".
2. WHEN the Ingestion_Service fails 3 consecutive refreshes against Internal_Prices_API, THE Dashboard SHALL display a banner "Prices feed unavailable — showing snapshot from {timestamp}".
3. WHEN the Ingestion_Service fails 3 consecutive refreshes against Finedge_API, THE Dashboard SHALL display a banner "Financial data unavailable — showing snapshot from {timestamp}".
4. WHEN the Ingestion_Service fails 3 consecutive refreshes against Sector_Rotation_API, THE Dashboard SHALL display a banner "Symbol lookup unavailable — some stocks may be missing".
5. WHEN a subsequent refresh against a failed API succeeds, THE Dashboard SHALL remove the corresponding banner within 60 seconds.

### Requirement 27: Filter and Heading Organization for Q1FY27

**User Story:** As a trader, I want filters and headings organized for Q1FY27, so that the interface is intuitive for the current quarter.

#### Acceptance Criteria

1. THE Dashboard SHALL display filters in the order: Quarter selector, Date range, Movement (ALL/GAINERS/LOSERS), Sector, Market Cap, Debut, Search.
2. THE Dashboard SHALL group related filters visually with dividers or spacing.
3. WHEN Q1FY27 is selected, THE Dashboard SHALL display "Q1FY27 Post-Concall Drift Dashboard" as the main heading.
4. THE Dashboard SHALL display the active filter summary below the filters showing count of active filters.
5. THE Dashboard SHALL provide a "Clear All Filters" button that resets all filters to defaults except Quarter.
