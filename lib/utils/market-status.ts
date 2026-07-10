import { formatInTimeZone } from "date-fns-tz";
import type { MarketState } from "@/lib/types";
import { TradingCalendar } from "@/lib/utils/trading-days";
import { IST } from "@/lib/utils/formatters";

// NSE/BSE regular session: 09:15–15:30 IST on a trading day.
export function marketStatus(now: Date, cal: TradingCalendar): MarketState {
  const istDate = formatInTimeZone(now, IST, "yyyy-MM-dd");
  if (!cal.isTradingDay(istDate)) return "Closed";
  const hhmm = formatInTimeZone(now, IST, "HH:mm");
  const [h, m] = hhmm.split(":").map(Number);
  const minutes = h * 60 + m;
  const open = 9 * 60 + 15;
  const close = 15 * 60 + 30;
  return minutes >= open && minutes <= close ? "Open" : "Closed";
}
