# Technical Design Document: Post-Concall Announcement Drift Dashboard

## Overview

The Post-Concall Announcement Drift Dashboard is a comprehensive stock market analytics application that tracks how NSE- and BSE-listed Indian equities move after their quarterly earnings conference calls. The system integrates multiple data sources (Tijori API, Finedge API, Internal Prices API, Sector Rotation API, Screener.in, and BSE Proxy) to compute discrete 1-day, 2-day, and 3-day price drift windows following concalls.

### Key Capabilities

1. **Multi-Source Data Aggregation** - Unified data pipeline from 6+ external APIs
2. **Discrete Drift Calculation** - 1D, 2D, 3D post-concall price movements (not cumulative)
3. **Debut Stock Detection** - Identify IPOs reporting earnings for the first time
4. **Rich Filtering** - Quarter, date range, sector, market cap, gainers/losers, search
5. **Real-time Status** - Feed freshness and market session indicators
6. **Optimized Performance** - Multi-tier caching strategy to minimize API calls

### Design Goals

- **Accuracy**: Precise drift calculations using trading-day-aware logic
- **Responsiveness**: Sub-second UI interactions with cached data
- **Resilience**: Graceful degradation when APIs fail
- **Scalability**: Handle 2000+ stocks across multiple quarters
