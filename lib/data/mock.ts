// Deterministic, realistic mock dataset so the dashboard runs end-to-end with no
// API key. Shapes match what the real ingestion produces. Swap in Finedge by
// setting FINEDGE_API_KEY — see lib/data/store.ts.

import type { EarningsEvent, PriceHistory, Symbol, Quarter } from "@/lib/types";
import { TradingCalendar } from "@/lib/utils/trading-days";

// The "as-of" date the mock world is generated up to (matches the project's demo date).
const CURRENT_DATE = "2026-07-08";

// Small seeded RNG (mulberry32) for stable output across runs.
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Seed {
  ticker: string;
  name: string;
  sector: string;
  industry: string;
  bse: string | null;
  basePrice: number;
  mcapCr: number;
  debut?: boolean; // only reports in Q1FY27
  bias: number; // post-concall drift tendency for the latest quarter
}

// Curated universe: mix of debuts (from the design brief) and established names.
const SEEDS: Seed[] = [
  { ticker: "AMAGI", name: "Amagi Media Labs Ltd", sector: "IT", industry: "IT:Products", bse: null, basePrice: 573, mcapCr: 12000, debut: true, bias: 0.14 },
  { ticker: "AWFIS", name: "Awfis Space Solutions Ltd", sector: "Realty", industry: "Commercial Services", bse: "544213", basePrice: 640, mcapCr: 4500, debut: true, bias: -0.06 },
  { ticker: "ROLEXRINGS", name: "Rolex Rings Ltd", sector: "Capital Goods", industry: "Auto Components", bse: "543325", basePrice: 1980, mcapCr: 5400, debut: true, bias: -0.03 },
  { ticker: "GATEWAY", name: "Gateway Distriparks Ltd", sector: "Services", industry: "Logistics", bse: "532622", basePrice: 92, mcapCr: 4600, debut: true, bias: -0.02 },
  { ticker: "SETL", name: "Sterling Tools Ltd", sector: "Capital Goods", industry: "Auto Components", bse: "530759", basePrice: 340, mcapCr: 1200, debut: true, bias: 0.05 },
  { ticker: "CGCL", name: "Capri Global Capital Ltd", sector: "Financials", industry: "NBFC", bse: "531595", basePrice: 165, mcapCr: 13600, bias: 0.11 },
  { ticker: "RELIANCE", name: "Reliance Industries Ltd", sector: "Diversified", industry: "Oil & Gas", bse: "500325", basePrice: 2920, mcapCr: 1975000, bias: 0.015 },
  { ticker: "HDFCBANK", name: "HDFC Bank Ltd", sector: "Financials", industry: "Private Bank", bse: "500180", basePrice: 1650, mcapCr: 1180000, bias: 0.008 },
  { ticker: "INFY", name: "Infosys Ltd", sector: "IT", industry: "IT:Services", bse: "500209", basePrice: 1580, mcapCr: 656000, bias: -0.02 },
  { ticker: "TCS", name: "Tata Consultancy Services Ltd", sector: "IT", industry: "IT:Services", bse: "532540", basePrice: 3850, mcapCr: 1400000, bias: -0.01 },
  { ticker: "ITC", name: "ITC Ltd", sector: "FMCG", industry: "Diversified FMCG", bse: "500875", basePrice: 470, mcapCr: 588000, bias: 0.02 },
  { ticker: "TATAMOTORS", name: "Tata Motors Ltd", sector: "Auto", industry: "Automobiles", bse: "500570", basePrice: 690, mcapCr: 255000, bias: 0.04 },
  { ticker: "MARUTI", name: "Maruti Suzuki India Ltd", sector: "Auto", industry: "Automobiles", bse: "532500", basePrice: 12800, mcapCr: 402000, bias: -0.015 },
  { ticker: "SUNPHARMA", name: "Sun Pharmaceutical Industries Ltd", sector: "Healthcare", industry: "Pharma", bse: "524715", basePrice: 1720, mcapCr: 413000, bias: 0.025 },
  { ticker: "CIPLA", name: "Cipla Ltd", sector: "Healthcare", industry: "Pharma", bse: "500087", basePrice: 1490, mcapCr: 120000, bias: -0.03 },
  { ticker: "TATASTEEL", name: "Tata Steel Ltd", sector: "Metals", industry: "Iron & Steel", bse: "500470", basePrice: 165, mcapCr: 206000, bias: -0.05 },
  { ticker: "JSWSTEEL", name: "JSW Steel Ltd", sector: "Metals", industry: "Iron & Steel", bse: "500228", basePrice: 940, mcapCr: 230000, bias: 0.03 },
  { ticker: "LT", name: "Larsen & Toubro Ltd", sector: "Capital Goods", industry: "Construction", bse: "500510", basePrice: 3620, mcapCr: 498000, bias: 0.06 },
  { ticker: "ASIANPAINT", name: "Asian Paints Ltd", sector: "Consumer Durables", industry: "Paints", bse: "500820", basePrice: 2280, mcapCr: 218000, bias: -0.04 },
  { ticker: "TITAN", name: "Titan Company Ltd", sector: "Consumer Durables", industry: "Jewellery", bse: "500114", basePrice: 3410, mcapCr: 302000, bias: 0.07 },
  { ticker: "BHARTIARTL", name: "Bharti Airtel Ltd", sector: "Telecom", industry: "Telecom Services", bse: "532454", basePrice: 1620, mcapCr: 920000, bias: 0.05 },
  { ticker: "WIPRO", name: "Wipro Ltd", sector: "IT", industry: "IT:Services", bse: "507685", basePrice: 285, mcapCr: 148000, bias: -0.06 },
  { ticker: "DMART", name: "Avenue Supermarts Ltd", sector: "Retail", industry: "Retail", bse: "540376", basePrice: 4150, mcapCr: 270000, bias: 0.03 },
  { ticker: "NESTLEIND", name: "Nestle India Ltd", sector: "FMCG", industry: "Packaged Foods", bse: "500790", basePrice: 2450, mcapCr: 236000, bias: 0.01 },
  { ticker: "POLYCAB", name: "Polycab India Ltd", sector: "Capital Goods", industry: "Cables", bse: "542652", basePrice: 6900, mcapCr: 103000, bias: 0.09 },
  { ticker: "PERSISTENT", name: "Persistent Systems Ltd", sector: "IT", industry: "IT:Services", bse: "533179", basePrice: 5800, mcapCr: 89000, bias: 0.12 },
  { ticker: "TATAELXSI", name: "Tata Elxsi Ltd", sector: "IT", industry: "IT:Products", bse: "500408", basePrice: 6200, mcapCr: 38000, bias: -0.08 },
  { ticker: "DIXON", name: "Dixon Technologies India Ltd", sector: "Consumer Durables", industry: "Electronics", bse: "540699", basePrice: 14200, mcapCr: 85000, bias: 0.15 },
];

// Announcement/result-date window for a quarter's earnings season.
export function announcementWindow(q: Quarter): { from: string; to: string } {
  const m = /^Q([1-4])FY(\d{2})$/.exec(q)!;
  const qn = Number(m[1]);
  const fyEnd = 2000 + Number(m[2]);
  switch (qn) {
    case 1:
      return { from: `${fyEnd - 1}-07-01`, to: `${fyEnd - 1}-09-30` };
    case 2:
      return { from: `${fyEnd - 1}-10-01`, to: `${fyEnd - 1}-12-31` };
    case 3:
      return { from: `${fyEnd}-01-01`, to: `${fyEnd}-03-31` };
    default:
      return { from: `${fyEnd}-04-01`, to: `${fyEnd}-06-30` };
  }
}

const CONCALL_TIMES = ["09:47", "10:15", "11:00", "12:30", "14:00", "15:30", "16:30", "17:00"];

function addDaysISO(iso: string, n: number): string {
  const [y, mo, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

// Pick an earnings date inside a quarter's window (weighted toward completed drift
// windows for the current quarter so the table is populated).
function pickEarnDate(seed: Seed, q: Quarter, r: () => number, cal: TradingCalendar): string {
  const w = announcementWindow(q);
  if (q === "Q1FY27") {
    // Spread across early July 2026 with most before the demo date for full drift.
    const roll = r();
    let day: string;
    if (roll < 0.55) day = `2026-07-0${1 + Math.floor(r() * 3)}`; // 01-03
    else if (roll < 0.8) day = `2026-07-0${4 + Math.floor(r() * 5)}`; // 04-08
    else day = `2026-07-${String(9 + Math.floor(r() * 6)).padStart(2, "0")}`; // 09-14 (future)
    return cal.firstTradingDayOnOrAfter(day);
  }
  // Prior quarters: place mid-window, fully in the past.
  const span = Math.floor(
    (Date.UTC(...(w.to.split("-").map(Number) as [number, number, number])) -
      Date.UTC(...(w.from.split("-").map(Number) as [number, number, number]))) /
      86400000
  );
  const off = Math.floor(r() * Math.max(1, span - 10)) + 3;
  return cal.firstTradingDayOnOrAfter(addDaysISO(w.from, off));
}

export interface MockDataset {
  symbols: Symbol[];
  events: EarningsEvent[];
  histories: Record<string, PriceHistory>;
  holidays: string[];
}

const HOLIDAYS_2026 = [
  "2026-01-26",
  "2026-03-06",
  "2026-03-25",
  "2026-04-01",
  "2026-04-14",
  "2026-05-01",
  "2026-08-15",
  "2026-10-02",
  "2026-11-09",
];

export function buildMockDataset(quarters: Quarter[]): MockDataset {
  const cal = new TradingCalendar(HOLIDAYS_2026);
  const symbols: Symbol[] = [];
  const events: EarningsEvent[] = [];
  const histories: Record<string, PriceHistory> = {};
  const now = new Date().toISOString();

  // Quarters to seed history for (selectable + 4 preceding of the oldest for debut logic).
  const allQuarters = quarters;

  for (let i = 0; i < SEEDS.length; i++) {
    const s = SEEDS[i];
    const r = rng(0xa11ce + i * 2654435761);

    symbols.push({
      ticker: s.ticker,
      companyName: s.name,
      exchange: s.bse ? "BOTH" : "NSE",
      nseCode: s.ticker,
      bseCode: s.bse,
      sector: s.sector,
      industry: s.industry,
      mCap: s.mcapCr * 1e7, // Crore -> Rupees
      pe: Math.round((12 + ((i * 37) % 44) + (i % 2) * 3.5) * 10) / 10, // stable demo PE ~12-56
      ltp: null, // filled from prices in store
      fetchTimestamp: now,
    });

    const closes: Record<string, number> = {};

    // Which quarters does this ticker report in?
    const reportQuarters = s.debut ? (["Q1FY27"] as Quarter[]) : allQuarters;

    for (const q of reportQuarters) {
      const earn = pickEarnDate(s, q, r, cal);
      const time = CONCALL_TIMES[Math.floor(r() * CONCALL_TIMES.length)];
      const concall = `${earn}T${time}:00+05:30`;
      events.push({ ticker: s.ticker, quarter: q, earnDate: earn, concallDatetime: concall });

      // Build a price walk around this event, capped at CURRENT_DATE.
      const baselineDay = cal.lastTradingDayOnOrBefore(earn);
      // walk 25 trading days before baseline
      let cursor = baselineDay;
      let price = s.basePrice * (0.85 + r() * 0.3);
      const pre: string[] = [];
      for (let k = 0; k < 25; k++) {
        cursor = cal.lastTradingDayBefore(cursor);
        pre.push(cursor);
      }
      pre.reverse();
      for (const d of pre) {
        price *= 1 + (r() - 0.5) * 0.03;
        closes[d] = round2(price);
      }
      const baseline = round2(price * (1 + (r() - 0.5) * 0.02));
      if (baselineDay <= CURRENT_DATE) closes[baselineDay] = baseline;

      // Post-concall drift realized over the next 3 trading days (if <= CURRENT_DATE).
      const nexts = cal.nextTradingDays(baselineDay, 3);
      let cum = 0;
      for (let w = 0; w < nexts.length; w++) {
        const d = nexts[w];
        const step = s.bias / 2 + (r() - 0.5) * 0.04; // per-day drift + noise
        cum += step;
        if (d <= CURRENT_DATE) closes[d] = round2(baseline * (1 + cum));
      }
    }

    histories[s.ticker] = { ticker: s.ticker, closes };
  }

  return { symbols, events, histories, holidays: HOLIDAYS_2026 };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export { CURRENT_DATE as MOCK_CURRENT_DATE };
