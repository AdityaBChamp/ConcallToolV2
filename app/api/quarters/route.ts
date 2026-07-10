import { NextResponse } from "next/server";
import { getQuarters } from "@/lib/data/store";
import { DEFAULT_QUARTER } from "@/lib/utils/quarter-utils";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ quarters: getQuarters(), default: DEFAULT_QUARTER });
}
