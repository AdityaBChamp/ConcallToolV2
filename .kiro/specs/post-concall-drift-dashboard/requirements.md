# Requirements Document

## Introduction

The Post-Concall Announcement Drift Dashboard is a web-based stock market analytics tool that tracks how NSE- and BSE-listed stocks move after their quarterly earnings concalls (earnings conference calls). The dashboard ingests the universe of listed symbols along with market capitalization and last traded price from the Tijori API, joins that data with a quarterly earnings calendar (earnings announcement dates and concall dates/times), and computes short-window price drift (1-day, 2-day, and 3-day) after each concall.

Users can filter the resulting table by quarter (for example Q4FY26 or Q1FY27), by date range (Yesterday, Today, Tomorrow, Next 7 days, Last 7 days, Custom), by sector, by market capitalization range, by top gainers or losers, and by ticker or company search. Users can toggle Comfy or Compact row density, choose which columns are visible, switch to a dark theme, sort by any column, export the current view to CSV, and open a ticker in TradingView by tapping it. The dashboard also surfaces feed freshness (Fresh or Stale) and market session status (Open or Closed), and tags newly listed instruments (post-IPO first-time reporters) with a DEBUT badge so users can either include, exclude, or highlight them.

## Glossary

- **Dashboard**: The Post-Concall Announcement Drift single-page web application described in this document.
- **Ingestion_Service**: The backend component that fetches, normalizes, caches, and serves symbols, prices, and earnings events to the Dashboard.
- **Tijori_API**: The upstream provider used to retrieve the list of NSE- and BSE-listed symbols with market capitalization and Last Traded Price.
- **Earnings_Calendar_API**: The upstream provider used to retrieve quarterly earnings announcement dates and concall dates and times for listed symbols.
- **Price_History_Service**: The upstream or internal source used to retrieve historical daily closing prices required to compute post-concall drift windows.
- **Drift_Calculator**: The component that computes percentage price change over 1-day, 2-day, and 3-day windows following a concall.
- **Filter_Engine**: The Dashboard component that applies quarter, date range, sector, market cap, gainer/loser, debut, and search filters to the row set.
- **Row**: A single Ticker-plus-quarter record shown in the Dashboard table.
- **LTP**: Last Traded Price of a symbol during the most recent completed or ongoing trading session.
- **MCap**: Market Capitalization in Indian Rupees, typically expressed in Crore (Cr) or Gross (Gr) units in the UI.
- **Quarter**: An Indian fiscal quarter identifier in the format Q{1-4}FY{YY}, for example Q1FY27 covers April to June 2026.
- **Earn_Date**: The date on which a company publishes its quarterly earnings results.
- **Concall_Datetime**: The scheduled date and time of the quarterly earnings conference call.
- **Delta_Earn**: The percentage change in closing price from the trading day before Earn_Date to the trading day after Earn_Date.
- **Delta_Call_1D**: The percentage change in closing price from the last close before Concall_Datetime to the close 1 trading day after Concall_Datetime.
- **Delta_Call_2D**: The percentage change in closing price from the last close before Concall_Datetime to the close 2 trading days after Concall_Datetime.
- **Delta_Call_3D**: The percentage change in closing price from the last close before Concall_Datetime to the close 3 trading days after Concall_Datetime.
- **Baseline_Price**: The closing price on the last trading day at or before Concall_Datetime, used as the denominator for post-concall drift.
- **Debut**: A symbol that has no prior quarterly earnings result in the last 4 fiscal quarters preceding the current quarter, typically newly listed after an IPO.
- **Feed_Status**: A Dashboard indicator with the values Fresh or Stale, reflecting how recently ingested data was refreshed.
- **Market_Status**: A Dashboard indicator with the values Open or Closed, reflecting whether NSE and BSE regular sessions are currently open.
- **TradingView_URL**: The external deep link `https://www.tradingview.com/symbols/{EXCHANGE}-{TICKER}/` used to open a symbol in TradingView.
- **View_Mode**: The row density setting, with the values Comfy or Compact.

## Requirements

### Requirement 1: Symbol, Market Cap, and LTP Ingestion from Tijori

**User Story:** As a trader, I want the Dashboard to load all NSE- and BSE-listed symbols with their market cap and last traded price, so that every row I see reflects an up-to-date investable universe.

#### Acceptance Criteria

1. WHEN the Ingestion_Service starts a scheduled refresh cycle, THE Ingestion_Service SHALL request the full symbol list with market capitalization and Last Traded Price from the Tijori_API.
2. WHEN the Tijori_API returns a successful response, THE Ingestion_Service SHALL store each symbol with the fields ticker, company name, exchange, sector, MCap in Rupees, and LTP in Rupees.
3. WHEN the Ingestion_Service persists a symbol record, THE Ingestion_Service SHALL record the fetch timestamp on the record.
4. IF the Tijori_API returns an HTTP error or a malformed payload, THEN THE Ingestion_Service SHALL retain the previous successful snapshot and mark Feed_Status as Stale.
5. THE Ingestion_Service SHALL refresh symbol, MCap, and LTP data at a configurable interval with a default of 5 minutes during market hours and 60 minutes outside market hours.
6. WHERE a Tijori_API record is missing a sector value, THE Ingestion_Service SHALL store the sector as "Unclassified".

### Requirement 2: Earnings Calendar Ingestion

**User Story:** As a trader, I want the Dashboard to load earnings announcement dates and concall dates and times for every symbol, so that I can see which stocks reported when.

#### Acceptance Criteria

1. WHEN the Ingestion_Service starts a scheduled refresh cycle, THE Ingestion_Service SHALL request earnings announcement dates and concall dates and times from the Earnings_Calendar_API for the currently selectable quarters.
2. WHEN the Earnings_Calendar_API returns a successful response, THE Ingestion_Service SHALL store each event with the fields ticker, quarter, Earn_Date, and Concall_Datetime.
3. IF the Earnings_Calendar_API returns a Concall_Datetime without a time component, THEN THE Ingestion_Service SHALL store the time as 00:00 in the exchange local time zone Asia/Kolkata.
4. IF the Earnings_Calendar_API returns no concall event for a ticker in a given quarter, THEN THE Ingestion_Service SHALL store an event record with Earn_Date populated and Concall_Datetime null.
5. IF the Earnings_Calendar_API returns an HTTP error or a malformed payload, THEN THE Ingestion_Service SHALL retain the previous successful snapshot and mark Feed_Status as Stale.
6. THE Ingestion_Service SHALL refresh earnings calendar data at a configurable interval with a default of 15 minutes.

### Requirement 3: Post-Concall Drift Calculation over 1D, 2D, and 3D Windows

**User Story:** As a trader, I want the % Δ call column to reflect 1-day, 2-day, and 3-day drift after the concall rather than a cumulative till-date value, so that I can evaluate short-term reactions consistently across rows.

#### Acceptance Criteria

1. WHEN the Drift_Calculator processes a Row with a non-null Concall_Datetime, THE Drift_Calculator SHALL compute Delta_Call_1D as ((close on trading day 1 after Concall_Datetime) minus Baseline_Price) divided by Baseline_Price multiplied by 100.
2. WHEN the Drift_Calculator processes a Row with a non-null Concall_Datetime, THE Drift_Calculator SHALL compute Delta_Call_2D as ((close on trading day 2 after Concall_Datetime) minus Baseline_Price) divided by Baseline_Price multiplied by 100.
3. WHEN the Drift_Calculator processes a Row with a non-null Concall_Datetime, THE Drift_Calculator SHALL compute Delta_Call_3D as ((close on trading day 3 after Concall_Datetime) minus Baseline_Price) divided by Baseline_Price multiplied by 100.
4. THE Drift_Calculator SHALL define Baseline_Price as the closing price on the last trading day at or before Concall_Datetime.
5. IF the required trading day close after Concall_Datetime has not yet occurred, THEN THE Drift_Calculator SHALL set the corresponding window value to null.
6. IF Baseline_Price is unavailable for a Row, THEN THE Drift_Calculator SHALL set Delta_Call_1D, Delta_Call_2D, and Delta_Call_3D to null and mark the Row as "no baseline".
7. THE Drift_Calculator SHALL NOT compute Delta_Call values as cumulative percentage change from Concall_Datetime to the current date.
8. WHEN the Dashboard renders the % Δ call column, THE Dashboard SHALL display Delta_Call_1D, Delta_Call_2D, and Delta_Call_3D as three distinct values within the column with clear 1D, 2D, and 3D labels.
9. WHEN a Delta_Call window value is null, THE Dashboard SHALL display an em-dash "—" in that window's slot.
10. THE Dashboard SHALL count and display the number of Rows that have a Baseline_Price available in the current filtered view.

### Requirement 4: Delta Earn Calculation

**User Story:** As a trader, I want to see the price reaction on the earnings result date itself, so that I can compare it to the post-concall drift.

#### Acceptance Criteria

1. WHEN the Drift_Calculator processes a Row with a non-null Earn_Date, THE Drift_Calculator SHALL compute Delta_Earn as ((close on the first trading day at or after Earn_Date) minus (close on the last trading day before Earn_Date)) divided by (close on the last trading day before Earn_Date) multiplied by 100.
2. IF the close on the first trading day at or after Earn_Date is not yet available, THEN THE Drift_Calculator SHALL set Delta_Earn to null.
3. WHEN Delta_Earn is null, THE Dashboard SHALL display an em-dash "—" in the Δ earn column for that Row.

### Requirement 5: Quarter Selection and Header Reorganization

**User Story:** As a trader, I want to switch the view between fiscal quarters such as Q4FY26 and Q1FY27, so that I can analyze drift for the reporting cycle I care about.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Quarter selector containing Q1FY27 as the default selection and the four immediately preceding quarters as additional options.
2. WHEN the user selects a Quarter, THE Filter_Engine SHALL restrict the Row set to events whose quarter matches the selected Quarter.
3. WHEN the user selects Q1FY27, THE Dashboard SHALL display the heading text "Q1FY27 Concall Drift" above the table.
4. WHEN the user selects a Quarter, THE Dashboard SHALL update the event date range summary to show the first and last Concall_Datetime present in the current filtered view in ISO 8601 date format.
5. WHEN the user selects a Quarter for which no events are loaded, THE Dashboard SHALL display the message "No events for {Quarter}" in place of the table body.
6. THE Dashboard SHALL persist the last selected Quarter in browser local storage under the key `pcd.quarter` and restore that selection on the next visit.

### Requirement 6: Debut Detection, Tagging, and Filtering

**User Story:** As a trader, I want the Dashboard to identify and tag debut stocks and let me include, exclude, or isolate them, so that I can distinguish first-time reporters from established reporters.

#### Acceptance Criteria

1. WHEN the Drift_Calculator processes a Row for the selected Quarter, THE Drift_Calculator SHALL mark the Row as Debut if no earnings event exists for the same ticker in any of the 4 fiscal quarters immediately preceding the selected Quarter.
2. WHEN the Dashboard renders a Row marked as Debut, THE Dashboard SHALL display a "DEBUT" tag adjacent to the ticker.
3. THE Dashboard SHALL present a Debut filter with the values Include, Exclude, and Only, with Include as the default.
4. WHEN the user selects the Exclude value on the Debut filter, THE Filter_Engine SHALL remove all Rows marked as Debut from the current view.
5. WHEN the user selects the Only value on the Debut filter, THE Filter_Engine SHALL retain only Rows marked as Debut in the current view.
6. WHERE a Row is marked as Debut and the Debut filter value is Include, THE Dashboard SHALL retain the Row in the current view and keep the DEBUT tag visible.

### Requirement 7: Date Range Filters

**User Story:** As a trader, I want to filter the table by common relative windows such as Today, Tomorrow, Yesterday, Next 7 days, Last 7 days, and a Custom range, so that I can focus on events near the current date.

#### Acceptance Criteria

1. THE Dashboard SHALL present date range filter options labeled ALL, Yesterday, Today, Tomorrow, Next 7 days, Last 7 days, and Custom.
2. WHEN the user selects Today, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date equals the current date in Asia/Kolkata.
3. WHEN the user selects Tomorrow, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date equals the current date plus 1 day in Asia/Kolkata.
4. WHEN the user selects Yesterday, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date equals the current date minus 1 day in Asia/Kolkata.
5. WHEN the user selects Next 7 days, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date is between the current date and the current date plus 7 days inclusive in Asia/Kolkata.
6. WHEN the user selects Last 7 days, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date is between the current date minus 7 days and the current date inclusive in Asia/Kolkata.
7. WHEN the user selects Custom and provides a start date and end date, THE Filter_Engine SHALL retain Rows whose Concall_Datetime date is between the provided start date and end date inclusive.
8. IF the user selects Custom with a start date later than the end date, THEN THE Dashboard SHALL display the message "Start date must be on or before end date" and retain the previous filter.
9. WHEN the user selects ALL, THE Filter_Engine SHALL apply no date range restriction on Concall_Datetime.

### Requirement 8: Gainers and Losers Filter

**User Story:** As a trader, I want to quickly see only the top gainers or top losers after concalls, so that I can spot the strongest reactions.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Movement filter with the values ALL, TOP GAINERS, and TOP LOSERS, with ALL as the default.
2. WHEN the user selects TOP GAINERS, THE Filter_Engine SHALL retain Rows whose Delta_Call_1D is greater than 0 and SHALL sort the Rows by Delta_Call_1D in descending order.
3. WHEN the user selects TOP LOSERS, THE Filter_Engine SHALL retain Rows whose Delta_Call_1D is less than 0 and SHALL sort the Rows by Delta_Call_1D in ascending order.
4. IF a Row has Delta_Call_1D equal to null, THEN THE Filter_Engine SHALL exclude the Row from both TOP GAINERS and TOP LOSERS views.

### Requirement 9: Sector Filter

**User Story:** As a trader, I want to filter the table by sector, so that I can focus on industries relevant to my thesis.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Sector filter populated with the distinct sector values present in the currently loaded symbol universe plus an "All sectors" option.
2. WHEN the user selects a sector value other than "All sectors", THE Filter_Engine SHALL retain only Rows whose sector matches the selected value.
3. WHEN the user selects "All sectors", THE Filter_Engine SHALL apply no sector restriction.

### Requirement 10: Market Capitalization Range Filter

**User Story:** As a trader, I want to constrain the table to stocks within a market cap range, so that I can screen by company size.

#### Acceptance Criteria

1. THE Dashboard SHALL present a market capitalization range control with a minimum bound and a maximum bound expressed in Crore.
2. WHEN the user adjusts the minimum bound to value M, THE Filter_Engine SHALL retain only Rows whose MCap in Crore is greater than or equal to M.
3. WHEN the user adjusts the maximum bound to value X, THE Filter_Engine SHALL retain only Rows whose MCap in Crore is less than or equal to X.
4. IF the user sets the minimum bound greater than the maximum bound, THEN THE Dashboard SHALL swap the two bounds before applying the filter.
5. WHEN the Ingestion_Service updates MCap values, THE Dashboard SHALL preserve the current minimum and maximum bounds selected by the user.

### Requirement 11: Ticker and Company Search

**User Story:** As a trader, I want to search by ticker or company name, so that I can find a specific stock quickly.

#### Acceptance Criteria

1. THE Dashboard SHALL present a search input that accepts free-text queries.
2. WHEN the user types a query of at least 1 character, THE Filter_Engine SHALL retain only Rows whose ticker contains the query as a case-insensitive substring or whose company name contains the query as a case-insensitive substring.
3. WHEN the user clears the search input, THE Filter_Engine SHALL apply no search restriction.
4. WHEN the user presses the Enter key with the search input focused and exactly one Row matches the query, THE Dashboard SHALL scroll that Row into view.

### Requirement 12: Column Sorting

**User Story:** As a trader, I want to sort the table by clicking any column header, so that I can rank stocks by any attribute.

#### Acceptance Criteria

1. WHEN the user clicks a column header, THE Dashboard SHALL sort the current Rows by that column in ascending order.
2. WHEN the user clicks the same column header a second consecutive time, THE Dashboard SHALL sort the current Rows by that column in descending order.
3. WHEN the user clicks the same column header a third consecutive time, THE Dashboard SHALL clear the sort on that column and restore the default sort by Concall_Datetime ascending.
4. WHEN a Row has a null value in the active sort column, THE Dashboard SHALL place the Row at the end of the sorted order regardless of ascending or descending direction.
5. THE Dashboard SHALL indicate the active sort column and direction with a visual arrow adjacent to the column header.

### Requirement 13: Column Visibility Selector

**User Story:** As a trader, I want to choose which columns are visible, so that I can tailor the view to my workflow.

#### Acceptance Criteria

1. THE Dashboard SHALL present a column visibility selector listing the columns Ticker, Company, Sector, MCap, LTP, Earn, Concall, Δ earn %, and Δ call %.
2. WHEN the user unchecks a column in the selector, THE Dashboard SHALL hide that column from the table.
3. WHEN the user checks a column in the selector, THE Dashboard SHALL show that column in the table.
4. THE Dashboard SHALL keep the Ticker column visible at all times and SHALL disable the Ticker toggle in the selector.
5. THE Dashboard SHALL persist the column visibility state in browser local storage under the key `pcd.columns` and restore that state on the next visit.

### Requirement 14: Comfy and Compact View Modes

**User Story:** As a trader, I want to switch between a comfortable row height and a dense row height, so that I can see more rows at once when needed.

#### Acceptance Criteria

1. THE Dashboard SHALL present a View_Mode toggle with the values Comfy and Compact, with Comfy as the default.
2. WHEN the user selects Compact, THE Dashboard SHALL render each Row with a row height of 28 pixels or less.
3. WHEN the user selects Comfy, THE Dashboard SHALL render each Row with a row height of 40 pixels or more.
4. THE Dashboard SHALL persist the selected View_Mode in browser local storage under the key `pcd.view` and restore that selection on the next visit.

### Requirement 15: Dark Mode

**User Story:** As a trader, I want to toggle a dark theme, so that the Dashboard is easier on the eyes during long sessions.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Dark mode toggle with the values Light and Dark.
2. WHEN the user selects Dark, THE Dashboard SHALL apply a dark color theme to every visible element.
3. WHEN the user selects Light, THE Dashboard SHALL apply a light color theme to every visible element.
4. THE Dashboard SHALL persist the selected theme in browser local storage under the key `pcd.theme` and restore that selection on the next visit.
5. WHERE the user has not previously set a theme, THE Dashboard SHALL initialize the theme to match the operating system preference reported by the `prefers-color-scheme` media query.

### Requirement 16: CSV Export

**User Story:** As a trader, I want to export the current view to a CSV file, so that I can analyze it in a spreadsheet.

#### Acceptance Criteria

1. THE Dashboard SHALL present a CSV export control.
2. WHEN the user activates the CSV export control, THE Dashboard SHALL generate a CSV file containing every Row currently visible after all filters and sorts have been applied.
3. THE Dashboard SHALL include the columns Ticker, Company, Sector, MCap_Cr, LTP, Earn_Date, Concall_Datetime, Delta_Earn_Pct, Delta_Call_1D_Pct, Delta_Call_2D_Pct, Delta_Call_3D_Pct, and Debut_Flag in the CSV file.
4. THE Dashboard SHALL format the CSV file name as `pcd-{quarter}-{yyyyMMddHHmm}.csv` where quarter is the selected Quarter and yyyyMMddHHmm is the current timestamp in Asia/Kolkata.
5. IF the current view contains 0 Rows, THEN THE Dashboard SHALL display the message "No rows to export" and SHALL NOT generate a file.

### Requirement 17: TradingView Deep Link on Ticker Tap

**User Story:** As a trader, I want to tap a ticker and open the chart in TradingView, so that I can inspect the price action directly.

#### Acceptance Criteria

1. WHEN the user taps or clicks a Ticker cell, THE Dashboard SHALL open the TradingView_URL for that symbol in a new browser tab.
2. THE Dashboard SHALL construct the TradingView_URL as `https://www.tradingview.com/symbols/{EXCHANGE}-{TICKER}/` where EXCHANGE is NSE or BSE from the Row and TICKER is the ticker from the Row.
3. WHERE a Row has both NSE and BSE listings, THE Dashboard SHALL construct the TradingView_URL using NSE as EXCHANGE.

### Requirement 18: Feed Freshness Indicator

**User Story:** As a trader, I want to know whether the data on screen is fresh or stale, so that I can trust or discount what I see.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Feed_Status indicator with the values Fresh and Stale.
2. WHEN the most recent successful Ingestion_Service refresh completed less than or equal to 2 times the configured refresh interval ago, THE Dashboard SHALL set Feed_Status to Fresh.
3. WHEN the most recent successful Ingestion_Service refresh completed more than 2 times the configured refresh interval ago, THE Dashboard SHALL set Feed_Status to Stale.
4. WHEN Feed_Status is Stale, THE Dashboard SHALL display the age of the most recent successful refresh in minutes next to the indicator.

### Requirement 19: Market Session Status Indicator

**User Story:** As a trader, I want the Dashboard to show whether NSE and BSE are open, so that I know if LTP values are ticking.

#### Acceptance Criteria

1. THE Dashboard SHALL present a Market_Status indicator with the values Open and Closed.
2. WHEN the current time in Asia/Kolkata is between 09:15 and 15:30 inclusive on a scheduled trading day, THE Dashboard SHALL set Market_Status to Open.
3. WHEN the current time in Asia/Kolkata is outside 09:15 to 15:30 or the current day is not a scheduled trading day, THE Dashboard SHALL set Market_Status to Closed.
4. THE Dashboard SHALL recompute Market_Status at least once every 60 seconds.

### Requirement 20: Row Count and Coverage Summary

**User Story:** As a trader, I want to see how many rows I am looking at and how many have a valid baseline, so that I understand data coverage.

#### Acceptance Criteria

1. THE Dashboard SHALL display a summary in the form "{visibleCount} of {totalCount} stocks, {baselineCount} with baseline" above the table.
2. WHEN any filter changes, THE Dashboard SHALL update visibleCount to the number of Rows currently displayed.
3. THE Dashboard SHALL define totalCount as the number of Rows in the selected Quarter before any filter is applied.
4. THE Dashboard SHALL define baselineCount as the number of Rows currently displayed for which Baseline_Price is not null.

### Requirement 21: API Error Surfacing

**User Story:** As a trader, I want the Dashboard to tell me when an upstream data source has failed, so that I do not misread stale data as current.

#### Acceptance Criteria

1. WHEN the Ingestion_Service has failed at least 3 consecutive refresh attempts against the Tijori_API, THE Dashboard SHALL display a banner reading "Tijori feed unavailable — showing last successful snapshot from {timestamp}".
2. WHEN the Ingestion_Service has failed at least 3 consecutive refresh attempts against the Earnings_Calendar_API, THE Dashboard SHALL display a banner reading "Earnings calendar unavailable — showing last successful snapshot from {timestamp}".
3. WHEN a subsequent refresh against a failed upstream succeeds, THE Dashboard SHALL remove the corresponding banner within 60 seconds.
