import { connection, NextResponse } from "next/server";
import { getMonitorSnapshot } from "@/lib/storage";

export async function GET() {
  await connection();
  const snapshot = await getMonitorSnapshot();
  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
}
