import { NextRequest, NextResponse } from "next/server";
import { getEvents } from "@/lib/data/store";
import { SELECTABLE_QUARTERS, DEFAULT_QUARTER } from "@/lib/utils/quarter-utils";
import type { Quarter } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("quarter") || DEFAULT_QUARTER) as Quarter;
  const quarter = SELECTABLE_QUARTERS.includes(q) ? q : DEFAULT_QUARTER;
  try {
    const payload = await getEvents(quarter);
    return NextResponse.json(payload);
  } catch (e) {
    return NextResponse.json(
      { error: (e as Error).message || "failed to load events" },
      { status: 500 }
    );
  }
}
