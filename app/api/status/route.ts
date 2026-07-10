import { NextResponse } from "next/server";
import { getStatus } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload = await getStatus();
  return NextResponse.json(payload);
}
