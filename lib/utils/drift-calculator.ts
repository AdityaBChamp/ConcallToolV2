import type { DriftResult, EarningsEvent, PriceHistory, Quarter } from "@/lib/types";
import { getPrecedingQuarters, DEBUT_LOOKBACK_QUARTERS } from "@/lib/utils/quarter-utils";

const pct = (after: number, base: number): number => ((after - base) / base) * 100;

/**
 * Compute post-concall drift for a single event.
 *
 * Trading days are derived from the price history itself: the dates that have a
 * close ARE the trading days. This is robust to gaps or an incomplete holiday
 * calendar (which previously caused a valid baseline to be missed).
 *
 * Baseline_Price = close on the last available trading day at or before Concall_Datetime.
 * Delta_Call_Nd  = ((close on the Nth trading day after baseline) - baseline) / baseline * 100.
 * Delta_Earn     = ((first close on/after earnDate) - (last close before earnDate)) / prev * 100.
 * Any not-yet-occurred close yields null for that window.
 */
export function calculateDrift(event: EarningsEvent, history: PriceHistory | undefined): DriftResult {
  const empty: DriftResult = {
    deltaEarn: null,
    deltaCall1D: null,
    deltaCall2D: null,
    deltaCall3D: null,
    baselinePrice: null,
    hasBaseline: false,
  };
  if (!history) return empty;
  const closes = history.closes;
  // Sorted list of dates that actually have a close = the real trading days.
  const days = Object.keys(closes).sort();
  if (days.length === 0) return empty;

  // Largest date <= target (binary-ish scan). Returns index into `days` or -1.
  const lastIdxOnOrBefore = (target: string): number => {
    let lo = 0,
      hi = days.length - 1,
      res = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (days[mid] <= target) {
        res = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return res;
  };

  // ---- Delta Earn ----
  let deltaEarn: number | null = null;
  if (event.earnDate) {
    const earn = event.earnDate.slice(0, 10);
    const postIdx = (() => {
      const i = lastIdxOnOrBefore(earn);
      // first close on/after earn: if days[i] === earn use i, else i+1
      if (i >= 0 && days[i] === earn) return i;
      return i + 1 < days.length ? i + 1 : -1;
    })();
    const prevIdx = (() => {
      // last close strictly before earn
      const i = lastIdxOnOrBefore(earn);
      if (i >= 0 && days[i] === earn) return i - 1;
      return i;
    })();
    if (prevIdx >= 0 && postIdx >= 0) {
      const prevClose = closes[days[prevIdx]];
      const postClose = closes[days[postIdx]];
      if (prevClose > 0) deltaEarn = pct(postClose, prevClose);
    }
  }

  // ---- Post-concall drift ----
  if (!event.concallDatetime) return { ...empty, deltaEarn };

  const concall = event.concallDatetime.slice(0, 10);
  const baseIdx = lastIdxOnOrBefore(concall);
  if (baseIdx < 0) return { ...empty, deltaEarn };
  const baselinePrice = closes[days[baseIdx]];
  if (baselinePrice == null || baselinePrice === 0) return { ...empty, deltaEarn };

  const closeAt = (offset: number): number | null => {
    const idx = baseIdx + offset;
    return idx < days.length ? closes[days[idx]] : null;
  };
  const c1 = closeAt(1);
  const c2 = closeAt(2);
  const c3 = closeAt(3);

  return {
    deltaEarn,
    baselinePrice,
    hasBaseline: true,
    deltaCall1D: c1 != null ? pct(c1, baselinePrice) : null,
    deltaCall2D: c2 != null ? pct(c2, baselinePrice) : null,
    deltaCall3D: c3 != null ? pct(c3, baselinePrice) : null,
  };
}

/**
 * Debut = no earnings/concall event for the same ticker in the last 2 years
 * (DEBUT_LOOKBACK_QUARTERS = 8 fiscal quarters) immediately preceding the
 * selected quarter.
 */
export function isDebut(
  ticker: string,
  currentQuarter: Quarter,
  allEvents: EarningsEvent[]
): boolean {
  const prior = new Set(getPrecedingQuarters(currentQuarter, DEBUT_LOOKBACK_QUARTERS));
  return !allEvents.some(
    (e) => e.ticker === ticker && prior.has(e.quarter)
  );
}
