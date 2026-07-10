import { NextResponse } from "next/server";
import { getUpcoming } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload = await getUpcoming();
  return NextResponse.json(payload);
}
