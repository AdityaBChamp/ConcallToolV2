import { NextRequest, NextResponse } from "next/server";
import { getEventsForDate } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: { date: string } }) {
  const date = (params.date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid date (expected YYYY-MM-DD)" }, { status: 400 });
  }
  try {
    return NextResponse.json(await getEventsForDate(date));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "failed" }, { status: 500 });
  }
}
