// Outbound-request accounting, so "how many API calls are we making" is a
// measured number rather than a guess.
//
// `attempts` counts actual HTTP requests (retries included) — this is what the
// upstream rate limiter sees. `calls` counts logical fetches. The gap between
// them is retry amplification, which is invisible if you only count call sites.

export interface EndpointStat {
  calls: number; // logical fetches initiated
  attempts: number; // HTTP requests actually sent (calls + retries)
  errors: number; // logical fetches that exhausted retries
  bytes: number; // response bytes, where known
  ms: number; // wall time spent in the client
}

const g = globalThis as unknown as { __pcdMetrics?: { counters: Map<string, EndpointStat>; since: number } };
const store = (g.__pcdMetrics ??= { counters: new Map(), since: Date.now() });

function slot(endpoint: string): EndpointStat {
  let s = store.counters.get(endpoint);
  if (!s) store.counters.set(endpoint, (s = { calls: 0, attempts: 0, errors: 0, bytes: 0, ms: 0 }));
  return s;
}

export const metrics = {
  call: (endpoint: string): void => {
    slot(endpoint).calls++;
  },
  attempt: (endpoint: string): void => {
    slot(endpoint).attempts++;
  },
  error: (endpoint: string): void => {
    slot(endpoint).errors++;
  },
  bytes: (endpoint: string, n: number): void => {
    slot(endpoint).bytes += n;
  },
  ms: (endpoint: string, n: number): void => {
    slot(endpoint).ms += n;
  },
};

export function snapshot(): { sinceISO: string; totals: EndpointStat; byEndpoint: Record<string, EndpointStat> } {
  const totals: EndpointStat = { calls: 0, attempts: 0, errors: 0, bytes: 0, ms: 0 };
  const byEndpoint: Record<string, EndpointStat> = {};
  for (const [k, v] of [...store.counters.entries()].sort((a, b) => b[1].attempts - a[1].attempts)) {
    byEndpoint[k] = { ...v };
    totals.calls += v.calls;
    totals.attempts += v.attempts;
    totals.errors += v.errors;
    totals.bytes += v.bytes;
    totals.ms += v.ms;
  }
  return { sinceISO: new Date(store.since).toISOString(), totals, byEndpoint };
}

export function reset(): void {
  store.counters.clear();
  store.since = Date.now();
}

// Collapse a request path to a stable label: /api/v1/company-profile/LT -> company-profile
export function label(path: string): string {
  const p = path.replace(/^\/api\/v1\//, "").replace(/^\//, "");
  return p.split("/")[0] || p;
}
