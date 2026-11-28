import { connection, NextRequest, NextResponse } from "next/server";
import { verifyCronAuth } from "@/lib/auth";
import { runCheckAndNotify } from "@/lib/monitor-runner";

async function handleCheck(request: NextRequest) {
  await connection();

  const auth = verifyCronAuth(request);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status ?? 401 }
    );
  }

  const forceNotify = request.nextUrl.searchParams.get("forceNotify") === "1";
  const payload = await runCheckAndNotify({ forceNotify });

  return NextResponse.json(
    { ok: true, ...payload },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(request: NextRequest) {
  return handleCheck(request);
}

export async function POST(request: NextRequest) {
  return handleCheck(request);
}
