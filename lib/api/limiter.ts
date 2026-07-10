// Global outbound rate limiter for Finedge.
//
// The old design had each pass pick its own fan-out (mapLimit 8 / 6 / 5), and
// those passes overlap — a quarter's deep hydration can run while another
// quarter's live-column refresh is in flight. Nothing knew the global rate, so
// we routinely tripped Finedge's throttle, which it signals as HTTP 200 with an
// `{"error":"too many requests"}` body. Each throttled call was then retried up
// to 4x, so the measured HTTP volume ran 1.4–2.6x the logical call count.
//
// Fixing the fan-out at the source is strictly better than retrying after the
// fact: a request that is never throttled costs one HTTP round trip.
//
// Two gates, both global:
//   - a token bucket capping sustained requests/second
//   - a semaphore capping in-flight requests
// Callers just await `schedule(fn)`.

const RPS = Number(process.env.FINEDGE_MAX_RPS) || 8;
const BURST = Number(process.env.FINEDGE_BURST) || 8;
const MAX_INFLIGHT = Number(process.env.FINEDGE_MAX_INFLIGHT) || 6;

interface LimiterState {
  tokens: number;
  last: number;
  inflight: number;
}

const g = globalThis as unknown as { __pcdLimiter?: LimiterState };
const st = (g.__pcdLimiter ??= { tokens: BURST, last: Date.now(), inflight: 0 });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function refill(): void {
  const now = Date.now();
  const elapsed = (now - st.last) / 1000;
  if (elapsed <= 0) return;
  st.tokens = Math.min(BURST, st.tokens + elapsed * RPS);
  st.last = now;
}

// Wait until both a token and an in-flight slot are available.
async function acquire(): Promise<void> {
  for (;;) {
    refill();
    if (st.tokens >= 1 && st.inflight < MAX_INFLIGHT) {
      st.tokens -= 1;
      st.inflight++;
      return;
    }
    // Sleep just long enough for the next token, or a short beat if we're only
    // blocked on concurrency (a completing request will free a slot).
    const needTokenMs = st.tokens >= 1 ? 0 : ((1 - st.tokens) / RPS) * 1000;
    await sleep(Math.max(15, Math.min(250, needTokenMs)));
  }
}

export async function schedule<T>(fn: () => Promise<T>): Promise<T> {
  await acquire();
  try {
    return await fn();
  } finally {
    st.inflight--;
  }
}

// Back-pressure signal: when the upstream tells us it is overloaded, drain the
// bucket so the whole process backs off, not just the one call that was hit.
export function penalize(seconds = 1): void {
  refill();
  st.tokens = Math.min(st.tokens, 0) - seconds * RPS;
}

export function stats(): { tokens: number; inflight: number; rps: number; maxInflight: number } {
  refill();
  return { tokens: Math.round(st.tokens * 100) / 100, inflight: st.inflight, rps: RPS, maxInflight: MAX_INFLIGHT };
}
