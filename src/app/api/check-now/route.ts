import { NextResponse } from "next/server";
import { MANUAL_CHECK_COOLDOWN_SEC } from "@/lib/config";
import { runCheckAndNotify } from "@/lib/monitor-runner";
import { getMonitorSnapshot, tryAcquireManualCooldown } from "@/lib/storage";

export async function POST() {
  const allowed = await tryAcquireManualCooldown();
  if (!allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Aguarde ${MANUAL_CHECK_COOLDOWN_SEC}s entre verificações manuais.`,
      },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const run = await runCheckAndNotify();
  const snapshot = await getMonitorSnapshot();

  return NextResponse.json(
    { ok: true, run, snapshot },
    { headers: { "Cache-Control": "no-store" } }
  );
}
