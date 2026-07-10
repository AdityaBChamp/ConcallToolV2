// Extract the *scheduled* concall date + time from an earnings-call intimation
// PDF (the exact slot lives only in the document text, not in any API field).
// Returns an IST-anchored ISO string, e.g. "2026-07-18T16:00:00+05:30", or a
// date-only string when the time can't be found, or null when nothing parses.
import { getDocumentProxy, extractText } from "unpdf";
import { metrics } from "@/lib/api/metrics";

// Bump whenever extractDate/extractTime/parseConcallDatetime change. Cached parse
// results are keyed by this, so a smarter parser re-reads PDFs instead of serving
// the old (possibly null) answer forever.
export const PARSER_VERSION = 1;

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

function extractTime(flat: string): string | null {
  // "HH:MM" (+ optional am/pm/hours) patterns, most-specific first.
  const hhmm = [
    /at\s+(\d{1,2})[:.](\d{2})\s*(a\.?m\.?|p\.?m\.?|hours|hrs|ist)?/i,
    /(\d{1,2})[:.](\d{2})\s*(a\.?m\.?|p\.?m\.?|hours|hrs)\s*\(?\s*ist/i,
    /(\d{1,2})[:.](\d{2})\s*(a\.?m\.?|p\.?m\.?|hours|hrs)/i,
  ];
  for (const rx of hhmm) {
    const m = flat.match(rx);
    if (!m) continue;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const suf = (m[3] || "").toLowerCase().replace(/\./g, "");
    if (suf.includes("pm") && h < 12) h += 12;
    if (suf.includes("am") && h === 12) h = 0;
    if (h > 23 || min > 59) continue;
    return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }
  // "at H am/pm" (no minutes).
  const m = flat.match(/at\s+(\d{1,2})\s*(a\.?m\.?|p\.?m\.?)/i);
  if (m) {
    let h = parseInt(m[1], 10);
    const suf = m[2].toLowerCase().replace(/\./g, "");
    if (suf.includes("pm") && h < 12) h += 12;
    if (suf.includes("am") && h === 12) h = 0;
    if (h <= 23) return `${String(h).padStart(2, "0")}:00`;
  }
  return null;
}

function extractDate(flat: string): string | null {
  const mon = MONTHS.join("|");
  const patterns: Array<{ rx: RegExp; order: "mdy" | "dmy" }> = [
    { rx: new RegExp(`on\\s+(?:\\w+day,?\\s+)?(${mon})\\s+(\\d{1,2}),?\\s+(\\d{4})`, "i"), order: "mdy" },
    { rx: new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(${mon})\\s*,?\\s*(\\d{4})`, "i"), order: "dmy" },
    { rx: new RegExp(`(${mon})\\s+(\\d{1,2}),?\\s+(\\d{4})`, "i"), order: "mdy" },
  ];
  for (const { rx, order } of patterns) {
    const m = flat.match(rx);
    if (!m) continue;
    const mo = order === "mdy" ? m[1] : m[2];
    const d = order === "mdy" ? m[2] : m[1];
    const y = m[3];
    const mi = MONTHS.indexOf(mo.toLowerCase());
    if (mi < 0) continue;
    return `${y}-${String(mi + 1).padStart(2, "0")}-${String(parseInt(d, 10)).padStart(2, "0")}`;
  }
  return null;
}

export function parseConcallDatetime(text: string): string | null {
  const flat = text.replace(/\s+/g, " ");
  const date = extractDate(flat);
  if (!date) return null; // without a date the parse is useless
  const time = extractTime(flat);
  return time ? `${date}T${time}:00+05:30` : date;
}

// Download an NSE/BSE announcement PDF and pull the scheduled concall datetime.
export async function fetchConcallDatetimeFromPdf(url: string): Promise<string | null> {
  if (!url) return null;
  const started = Date.now();
  metrics.call("concall-pdf");
  try {
    metrics.attempt("concall-pdf");
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        Referer: "https://www.nseindia.com/",
        Accept: "*/*",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      metrics.error("concall-pdf");
      return null;
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    metrics.bytes("concall-pdf", buf.byteLength);
    const pdf = await getDocumentProxy(buf);
    const { text } = await extractText(pdf, { mergePages: true });
    return parseConcallDatetime(text);
  } catch {
    metrics.error("concall-pdf");
    return null;
  } finally {
    metrics.ms("concall-pdf", Date.now() - started);
  }
}
