import { NextResponse } from "next/server";
import { getSectors } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const sectors = await getSectors();
  return NextResponse.json({ sectors });
}
