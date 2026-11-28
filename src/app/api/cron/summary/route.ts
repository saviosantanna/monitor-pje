import { connection, NextRequest, NextResponse } from "next/server";
import { verifyCronAuth } from "@/lib/auth";
import { getMonitorSnapshot, tryAcquireSummaryLock } from "@/lib/storage";
import {
  formatMorningSummary,
  formatWeeklySummary,
  sendTelegramMessage,
} from "@/lib/telegram";
import { getSaoPauloParts } from "@/lib/time";

async function handleSummary(request: NextRequest) {
  await connection();

  const auth = verifyCronAuth(request);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status ?? 401 }
    );
  }

  const rawType = request.nextUrl.searchParams.get("type");
  const summaryType: "morning" | "weekly" =
    rawType === "weekly" ? "weekly" : "morning";
  const force = request.nextUrl.searchParams.get("force") === "1";
  const { dateKey } = getSaoPauloParts();

  if (!force) {
    const acquired = await tryAcquireSummaryLock(summaryType, dateKey);
    if (!acquired) {
      return NextResponse.json(
        {
          ok: true,
          skipped: true,
          reason: `Resumo ${summaryType} já enviado hoje (${dateKey})`,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const snapshot = await getMonitorSnapshot();
  const message =
    summaryType === "weekly"
      ? formatWeeklySummary(snapshot)
      : formatMorningSummary(snapshot, dateKey);

  const delivery = await sendTelegramMessage(message);

  return NextResponse.json(
    {
      ok: true,
      type: summaryType,
      dateKey,
      telegram: delivery,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(request: NextRequest) {
  return handleSummary(request);
}

export async function POST(request: NextRequest) {
  return handleSummary(request);
}
