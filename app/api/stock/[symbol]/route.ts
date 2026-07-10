import { NextRequest, NextResponse } from "next/server";
import { getStockDetail } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: { symbol: string } }) {
  const detail = await getStockDetail(params.symbol);
  if (!detail) {
    return NextResponse.json({ error: `Unknown symbol: ${params.symbol}` }, { status: 404 });
  }
  return NextResponse.json(detail);
}
