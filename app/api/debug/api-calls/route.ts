import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { snapshot, reset } from "@/lib/api/metrics";
import { stats } from "@/lib/api/limiter";

export const dynamic = "force-dynamic";

// GET /api/debug/api-calls          -> outbound request counts since process start
// GET /api/debug/api-calls?reset=1  -> read, then zero the counters
export async function GET(req: NextRequest) {
  const out = { ...snapshot(), limiter: stats() };
  if (req.nextUrl.searchParams.get("reset") === "1") reset();
  return NextResponse.json(out);
}
