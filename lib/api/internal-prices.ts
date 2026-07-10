// Internal Prices API — current LTP (~15 min delayed) with NSE/BSE codes.
// GET /prices/all -> [{ nse_code, bse_code?, last_price }]

import { metrics } from "@/lib/api/metrics";

const BASE = process.env.INTERNAL_PRICES_URL;

export interface InternalPriceRow {
  nse_code: string;
  bse_code?: string;
  last_price: number;
}

export async function fetchAllLtp(): Promise<InternalPriceRow[]> {
  // Callers treat a throw as "no LTP available" and fall back to cached/empty data.
  if (!BASE) throw new Error("INTERNAL_PRICES_URL is not set");
  const started = Date.now();
  metrics.call("internal-prices");
  metrics.attempt("internal-prices");
  try {
    const res = await fetch(`${BASE}/prices/all`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      metrics.error("internal-prices");
      throw new Error(`internal-prices /prices/all -> ${res.status}`);
    }
    return (await res.json()) as InternalPriceRow[];
  } finally {
    metrics.ms("internal-prices", Date.now() - started);
  }
}
