import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { refresh, getStatus } from "@/lib/data/store";

export const dynamic = "force-dynamic";

// POST /api/refresh        -> re-pull the live feeds, keep prices + concall times
// POST /api/refresh?hard=1 -> also drop those, forcing a full (expensive) re-ingest
export async function POST(req: NextRequest) {
  const hard = req.nextUrl.searchParams.get("hard") === "1";
  await refresh(hard);
  return NextResponse.json({ ok: true, hard, status: await getStatus() });
}
