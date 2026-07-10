import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { ingest, lastIngest, role, getQuarters } from "@/lib/data/store";
import type { Quarter } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// This endpoint spends real API budget, so it always requires a shared secret —
// there is no "unauthenticated in dev" path. Cron calls it; nothing else should.
function authorized(req: NextRequest): boolean {
  const expected = process.env.INGEST_TOKEN;
  if (!expected) return false;
  const got = req.headers.get("x-ingest-token") ?? req.nextUrl.searchParams.get("token");
  return got === expected;
}

// GET /api/ingest -> role + last run report (no auth: read-only, no budget spent)
export function GET() {
  return NextResponse.json({ role: role(), lastIngest: lastIngest() });
}

// POST /api/ingest?quarter=Q4FY26 (repeatable; defaults to all selectable quarters)
export async function POST(req: NextRequest) {
  if (!process.env.INGEST_TOKEN) {
    return NextResponse.json({ error: "INGEST_TOKEN is not configured" }, { status: 503 });
  }
  if (!authorized(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (role() === "web") {
    return NextResponse.json({ error: "PCD_ROLE=web cannot ingest" }, { status: 409 });
  }

  const asked = req.nextUrl.searchParams.getAll("quarter") as Quarter[];
  const valid = new Set(getQuarters());
  const bad = asked.filter((q) => !valid.has(q));
  if (bad.length) {
    return NextResponse.json({ error: `unknown quarter(s): ${bad.join(", ")}` }, { status: 400 });
  }

  const report = await ingest(asked.length ? asked : undefined);
  return NextResponse.json(report, { status: report.ok ? 200 : 500 });
}
